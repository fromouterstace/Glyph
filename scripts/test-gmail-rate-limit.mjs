import test from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import {
  createGmailReadGate,
  GmailRateLimitError,
} from '../artifacts/api-server/src/lib/gmail-rate-limit.ts';
import {
  createHeaderReader,
  createScanBudget,
  scanHeaderPage,
} from '../artifacts/api-server/src/lib/reply-header-scan.ts';

const response = (status, retryAfter = null) => ({
  status,
  headers: { get: () => retryAfter },
});
function fixture() {
  let clock = Date.parse('2026-01-01T00:00:00Z');
  const waits = [];
  const gate = createGmailReadGate({
    now: () => clock,
    sleep: async (ms) => {
      waits.push(ms);
      clock += ms;
    },
  });
  return {
    gate,
    waits,
    now: () => clock,
    advance: (ms) => {
      clock += ms;
    },
  };
}

test('queued reads stop after one 429 instead of sending the rest of a burst', async () => {
  const { gate } = fixture();
  let calls = 0;
  const request = async () => {
    calls++;
    return response(429, '60');
  };
  const results = await Promise.allSettled([
    gate.run(request),
    gate.run(request),
    gate.run(request),
  ]);
  assert.equal(calls, 1);
  assert.ok(
    results.every(
      (r) => r.status === 'rejected' && r.reason instanceof GmailRateLimitError,
    ),
  );
});

test('idle gate eviction cannot discard a queued read or an active cooldown', async () => {
  const f = fixture();
  assert.equal(f.gate.isIdle(), true);
  const latch = Promise.withResolvers();
  const running = f.gate.run(() => latch.promise);
  assert.equal(f.gate.isIdle(), false);
  latch.resolve(response(200));
  await running;
  assert.equal(f.gate.isIdle(), true);
  await assert.rejects(f.gate.run(async () => response(429, '60')));
  assert.equal(f.gate.isIdle(), false);
  f.advance(60_000);
  assert.equal(f.gate.isIdle(), true);
});

test('numeric Retry-After prevents reads until the complete retry window expires', async () => {
  const f = fixture();
  await assert.rejects(f.gate.run(async () => response(429, '120')));
  f.advance(119_000);
  await assert.rejects(
    f.gate.run(async () => response(200)),
    GmailRateLimitError,
  );
  f.advance(1_000);
  assert.equal((await f.gate.run(async () => response(200))).status, 200);
});

test('HTTP-date Retry-After is honored without using the real clock', async () => {
  const f = fixture();
  const until = f.now() + 180_000;
  await assert.rejects(
    f.gate.run(async () => response(429, new Date(until).toUTCString())),
    (error) => error.retryAt === until,
  );
});

for (const header of [
  null,
  '',
  'not-a-date',
  '0',
  'Wed, 01 Jan 2020 00:00:00 GMT',
]) {
  test(`missing or unusable Retry-After ${JSON.stringify(header)} uses bounded backoff`, async () => {
    const f = fixture();
    await assert.rejects(
      f.gate.run(async () => response(429, header)),
      (error) => error.retryAt === f.now() + 60_000,
    );
    f.advance(60_000);
    await assert.rejects(
      f.gate.run(async () => response(429, header)),
      (error) => error.retryAt === f.now() + 120_000,
    );
  });
}

test('successful reads are serialized and spaced without automatic retries', async () => {
  const f = fixture();
  let active = 0,
    peak = 0;
  const request = async () => {
    active++;
    peak = Math.max(peak, active);
    await Promise.resolve();
    active--;
    return response(200);
  };
  await Promise.all([
    f.gate.run(request),
    f.gate.run(request),
    f.gate.run(request),
  ]);
  assert.equal(peak, 1);
  assert.deepEqual(f.waits, [250, 250]);
});

test('a network exception is not retried and does not poison subsequent reads', async () => {
  const f = fixture();
  let calls = 0;
  await assert.rejects(
    f.gate.run(async () => {
      calls++;
      throw new Error('offline');
    }),
    /offline/,
  );
  await f.gate.run(async () => response(200));
  assert.equal(calls, 1);
});

test('a cancelled queued read returns before the active read and never starts', async () => {
  const { gate } = fixture();
  const active = Promise.withResolvers();
  const first = gate.run(() => active.promise);
  await Promise.resolve();
  const controller = new AbortController();
  let cancelledCalls = 0;
  const cancelled = gate.run(async () => {
    cancelledCalls++;
    return response(200);
  }, controller.signal);
  const reason = new Error('read deadline');
  controller.abort(reason);
  await assert.rejects(cancelled, (error) => error === reason);
  assert.equal(gate.isIdle(), false);
  let nextCalls = 0;
  const next = gate.run(async () => {
    nextCalls++;
    return response(200);
  });
  assert.equal(nextCalls, 0);
  active.resolve(response(200));
  await first;
  await next;
  assert.equal(cancelledCalls, 0);
  assert.equal(nextCalls, 1);
  assert.equal(gate.isIdle(), true);
});

test('pre-cancelled reads neither enter the queue nor call the provider', async () => {
  const { gate } = fixture();
  await assert.rejects(
    gate.run(() => assert.fail('must not start'), AbortSignal.abort()),
    { name: 'AbortError' },
  );
  assert.equal(gate.isIdle(), true);
});

test('cancellation during spacing prevents a provider read without poisoning the queue', async () => {
  const controller = new AbortController();
  const gate = createGmailReadGate({
    now: () => 0,
    sleep: async () => controller.abort(),
  });
  await gate.run(async () => response(200));
  await assert.rejects(
    gate.run(() => assert.fail('must not start'), controller.signal),
    { name: 'AbortError' },
  );
  assert.equal((await gate.run(async () => response(200))).status, 200);
});

test('cancelling a started read does not abandon it or release queue ordering', async () => {
  const { gate } = fixture();
  const controller = new AbortController();
  const active = Promise.withResolvers();
  let started = false;
  const first = gate.run(() => {
    started = true;
    return active.promise;
  }, controller.signal);
  await Promise.resolve();
  assert.equal(started, true);
  controller.abort();
  let nextCalls = 0;
  const next = gate.run(async () => {
    nextCalls++;
    return response(200);
  });
  await Promise.resolve();
  assert.equal(nextCalls, 0);
  active.resolve(response(200));
  assert.equal((await first).status, 200);
  await next;
  assert.equal(nextCalls, 1);
});

test('ordinary provider permission errors are not mislabeled as rate limits', async () => {
  const f = fixture();
  assert.equal((await f.gate.run(async () => response(403))).status, 403);
});

test('a header scan commits successful replies before a later read fails', async () => {
  const saved = [];
  await assert.rejects(
    scanHeaderPage(
      ['one', 'two', 'three'],
      async (id) => {
        if (id === 'three') throw new Error('429');
        return id;
      },
      async (candidate) => {
        saved.push(candidate);
      },
    ),
    /429/,
  );
  assert.deepEqual(saved, ['one', 'two']);
});

test('a per-pass header budget yields an honest partial result without extra reads', async () => {
  const saved = [];
  const read = createHeaderReader(
    async (id) => id,
    () => false,
    2,
  );
  const complete = await scanHeaderPage(
    ['one', 'two', 'three'],
    read,
    async (value) => {
      saved.push(value);
    },
  );
  assert.equal(complete, false);
  assert.deepEqual(saved, ['one', 'two']);
});

test('cached headers do not consume the next pass budget, allowing forward progress', async () => {
  const read = createHeaderReader(
    async (id) => id,
    (id) => id === 'cached',
    1,
  );
  const saved = [];
  assert.equal(
    await scanHeaderPage(['cached', 'fresh'], read, async (value) => {
      saved.push(value);
    }),
    true,
  );
  assert.deepEqual(saved, ['cached', 'fresh']);
});

test('the default reply-scan budget uses the monotonic clock and stops at 1500ms', (t) => {
  let now = 10_000;
  t.mock.method(performance, 'now', () => now);
  t.mock.method(Date, 'now', () => {
    assert.fail('A scan deadline must not depend on wall-clock adjustments');
  });
  const allowed = createScanBudget();
  assert.equal(allowed(), true);
  now += 1_499;
  assert.equal(allowed(), true);
  now += 1;
  assert.equal(allowed(), false);
  now += 5_000;
  assert.equal(allowed(), false);
});

test('a custom reply-scan duration still uses the default monotonic clock', (t) => {
  let now = 50;
  t.mock.method(performance, 'now', () => now);
  const allowed = createScanBudget(10);
  now = 59;
  assert.equal(allowed(), true);
  now = 60;
  assert.equal(allowed(), false);
});

test('elapsed budget preserves completed work and resumes through cached headers next pass', async () => {
  let now = 0;
  const cache = new Set();
  const saved = [];
  let loads = 0;
  const load = async (id) => {
    if (!cache.has(id)) {
      loads++;
      now += 800;
      cache.add(id);
    }
    return id;
  };
  const pass = () =>
    scanHeaderPage(
      ['one', 'two', 'three'],
      createHeaderReader(
        load,
        (id) => cache.has(id),
        20,
        createScanBudget(1_500, () => now),
      ),
      async (id) => {
        saved.push(id);
      },
    );
  assert.equal(await pass(), false);
  assert.deepEqual(saved, ['one', 'two']);
  assert.equal(loads, 2);
  assert.equal(await pass(), true);
  assert.equal(loads, 3);
  assert.equal(saved.at(-1), 'three');
});

test('an exhausted shared budget prevents even cached header work from starting', async () => {
  let now = 0;
  const allowed = createScanBudget(1_500, () => now);
  let calls = 0;
  const read = createHeaderReader(
    async () => {
      calls++;
    },
    () => true,
    20,
    allowed,
  );
  now = 1_500;
  assert.equal(await read('cached'), undefined);
  assert.equal(calls, 0);
});
