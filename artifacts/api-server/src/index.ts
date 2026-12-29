import app from './app';
import { logger } from './lib/logger';
import { pool } from '@workspace/db';
import { startApiServerRuntime } from './lib/api-server-runtime';
import { observeRuntimeWarnings } from './lib/runtime-warnings';
import { createProductionWorkerLifecycle } from './lib/worker-lifecycle';
import { startTrackingRetention } from './lib/tracking-telemetry';

const rawPort = process.env['PORT'];

if (!rawPort) {
  throw new Error(
    'PORT environment variable is required but was not provided.',
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

const stopWarnings = observeRuntimeWarnings(logger);
const workers = createProductionWorkerLifecycle();
const stopRetention = startTrackingRetention();
startApiServerRuntime({
  app,
  port,
  logger,
  workers,
  stopOtherScheduling: () => {
    stopRetention();
    stopWarnings();
  },
  closeDependencies: () => pool.end(),
});
