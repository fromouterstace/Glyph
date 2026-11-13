import { createServer } from 'node:http';
import { createProductionApp } from './app.mjs';

const port = Number(process.env.PORT);
const log = (outcome, extra = {}) =>
  console.log(
    JSON.stringify({
      service: 'web',
      pid: process.pid,
      time: new Date().toISOString(),
      outcome,
      ...extra,
    }),
  );
if (!Number.isInteger(port) || port < 1 || port > 65535)
  throw new Error('PORT must be a valid web service port.');
const server = createServer(
  createProductionApp({ basePath: process.env.BASE_PATH || '/' }),
);
server.headersTimeout = 10_000;
server.requestTimeout = 15_000;
server.on('error', () => {
  log('listen_failed');
  process.exit(1);
});
server.listen(port, '0.0.0.0', () => log('listening', { port }));
let draining = false;
const shutdown = (signal) => {
  if (draining) return;
  draining = true;
  log('draining', { signal });
  const deadline = setTimeout(() => {
    server.closeAllConnections();
    log('shutdown_deadline');
    process.exit(1);
  }, 10_000);
  server.close((error) => {
    clearTimeout(deadline);
    log(error ? 'shutdown_failed' : 'drained');
    process.exit(error ? 1 : 0);
  });
  server.closeIdleConnections();
};
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
