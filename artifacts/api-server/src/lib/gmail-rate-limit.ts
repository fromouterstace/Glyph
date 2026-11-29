import { setTimeout as sleepFor } from 'node:timers/promises';

type ReadResponse = {
  status: number;
  headers: { get(name: string): string | null };
};

export class GmailRateLimitError extends Error {
  constructor(
    public readonly retryAt: number,
    now: number,
  ) {
    super(
      `Gmail checks are temporarily rate-limited. Try again in ${Math.max(1, Math.ceil((retryAt - now) / 1000))} seconds. Existing tracking and replies have not been removed.`,
    );
    this.name = 'GmailRateLimitError';
  }
}

function retryDeadline(response: ReadResponse, failures: number, now: number) {
  const header = response.headers.get('retry-after')?.trim();
  const seconds =
    header && /^\d+(?:\.\d+)?$/.test(header) ? Number(header) : NaN;
  const date = header ? Date.parse(header) : NaN;
  const requested = Number.isFinite(seconds) ? now + seconds * 1000 : date;
  const fallback =
    now + Math.min(900_000, 60_000 * 2 ** Math.min(failures - 1, 4));
  return Number.isFinite(requested) && requested > now ? requested : fallback;
}

export function createGmailReadGate({
  now = Date.now,
  sleep = sleepFor,
  spacingMs = 250,
} = {}) {
  let tail = Promise.resolve();
  let blockedUntil = 0;
  let lastStarted = -Infinity;
  let failures = 0;
  let pending = 0;
  const check = () => {
    if (blockedUntil > now())
      throw new GmailRateLimitError(blockedUntil, now());
  };
  return {
    isIdle: () => pending === 0 && blockedUntil <= now(),
    async run<T extends ReadResponse>(
      request: () => Promise<T>,
      signal?: AbortSignal | null,
    ): Promise<T> {
      signal?.throwIfAborted();
      pending++;
      let resolve!: (value: T) => void;
      let reject!: (reason: unknown) => void;
      const promise = new Promise<T>((yes, no) => {
        resolve = yes;
        reject = no;
      });
      const result = { promise, resolve, reject };
      const abortQueued = () => result.reject(signal?.reason);
      signal?.addEventListener('abort', abortQueued, { once: true });
      const job = tail.then(async () => {
        // Only cancel waiting callers here. Once started, the transport owns
        // cancellation; never abandon active work or release queue ordering.
        signal?.removeEventListener('abort', abortQueued);
        signal?.throwIfAborted();
        check();
        const wait = lastStarted + spacingMs - now();
        if (wait > 0) await sleep(wait);
        signal?.throwIfAborted();
        check();
        lastStarted = now();
        const response = await request();
        if (response.status === 429) {
          failures++;
          blockedUntil = retryDeadline(response, failures, now());
          throw new GmailRateLimitError(blockedUntil, now());
        }
        if (response.status >= 200 && response.status < 300) failures = 0;
        return response;
      });
      // A rejected read must not poison the queue or cause an automatic retry.
      tail = job.then(
        () => undefined,
        () => undefined,
      );
      void job.then(
        (value) => {
          pending--;
          result.resolve(value);
        },
        (error: unknown) => {
          pending--;
          result.reject(error);
        },
      );
      return result.promise;
    },
  };
}
