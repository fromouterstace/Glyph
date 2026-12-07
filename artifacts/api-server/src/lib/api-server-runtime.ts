import type { RequestListener } from 'node:http';
import type { Logger } from 'pino';
import {
  startManagedServer,
  type ManagedServerOptions,
} from './server-lifecycle';

type WorkerLifecycle = {
  start(): boolean;
  stop(): boolean;
};

export function startApiServerRuntime({
  app,
  port,
  logger,
  workers,
  stopOtherScheduling,
  closeDependencies,
  graceMs,
  host,
  exit,
}: {
  app: RequestListener;
  port: number;
  logger: Logger;
  workers: WorkerLifecycle;
  stopOtherScheduling?: () => void;
  closeDependencies: () => Promise<void>;
} & Pick<ManagedServerOptions, 'graceMs' | 'host' | 'exit'>) {
  const runtime = startManagedServer({
    app,
    port,
    logger,
    closeDependencies,
    graceMs,
    host,
    exit,
    stopScheduling() {
      try {
        workers.stop();
      } finally {
        stopOtherScheduling?.();
      }
    },
  });
  runtime.server.once('listening', () => workers.start());
  return runtime;
}
