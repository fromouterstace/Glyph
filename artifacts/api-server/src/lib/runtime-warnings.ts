import type { Logger } from 'pino';
import { Socket } from 'node:net';

/** Stack locations only: raw messages, arguments and socket objects are excluded. */
export function warningFrames(stack: string | undefined) {
  return (stack ?? '')
    .split('\n')
    .slice(1, 9)
    .flatMap((line) => {
      const location = line.match(/[A-Za-z0-9_.-]+\.[cm]?[jt]s:\d+:\d+/)?.[0];
      if (!location) return [];
      const module = /httpxy[@/]/.test(line)
        ? 'httpxy'
        : /http-proxy-middleware[@/]/.test(line)
          ? 'http-proxy-middleware'
          : 'application';
      return [{ module, location }];
    });
}

export function observeRuntimeWarnings(
  target: Logger,
  source = process,
  now = Date.now,
) {
  let nextSample = 0;
  let suppressed = 0;
  const handler = (
    warning: Error & { type?: string; count?: number; emitter?: unknown },
  ) => {
    if (warning.name !== 'MaxListenersExceededWarning') return;
    if (now() < nextSample) {
      suppressed++;
      return;
    }
    nextSample = now() + 60_000;
    target.warn(
      {
        outcome: 'listener_warning',
        event: warning.type === 'timeout' ? 'timeout' : 'other',
        emitter: warning.emitter instanceof Socket ? 'socket' : 'other',
        listenerCount:
          typeof warning.count === 'number' ? warning.count : undefined,
        suppressed,
        frames: warningFrames(warning.stack),
      },
      'Runtime listener warning',
    );
    suppressed = 0;
  };
  source.on('warning', handler);
  return () => source.off('warning', handler);
}
