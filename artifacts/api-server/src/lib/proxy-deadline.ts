import type { IncomingMessage, ServerResponse } from 'node:http';

/** A request-owned deadline, never a listener on a reusable client socket. */
export function armProxyDeadline(
  req: IncomingMessage,
  res: ServerResponse,
  deadlineMs = 15_000,
) {
  const cleanup = () => {
    clearTimeout(timer);
    res.off('finish', cleanup);
    res.off('close', cleanup);
  };
  const timer = setTimeout(() => req.destroy(), deadlineMs);
  timer.unref();
  res.once('finish', cleanup);
  res.once('close', cleanup);
  return cleanup;
}
