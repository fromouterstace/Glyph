import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer, request } from 'node:http';
import { fileURLToPath } from 'node:url';
import { isolatedDatabase } from './lib/database-fixture.mjs';
import { isApiProxyRoute } from './lib/api-proxy-routes.mjs';
import { startProcess } from './tests/helpers/process-harness.mjs';
import { createProductionApp } from '../artifacts/glyph/server/app.mjs';
import { runHttpContracts, runRuntimeProbes } from './lib/runtime-probes.mjs';

const httpOnly = process.argv.includes('--http-only');
let currentStage = 'environment validation';

async function command(args, overrides = {}) {
  const env = { ...process.env, ...overrides };
  delete env.NODE_TEST_CONTEXT;
  const child = spawn('pnpm', args, { env, stdio: 'inherit' });
  const [status, signal] = await once(child, 'exit');
  if (status !== 0 || signal) {
    const error = new Error('Runtime subprocess failed');
    error.name = 'RuntimeSubprocessError';
    error.exitCode = status;
    error.signal = signal;
    throw error;
  }
}

function proxy(api, web) {
  return createServer((req, res) => {
    if (!isApiProxyRoute(req.url)) return web(req, res);
    const upstream = request(
      new URL(req.url, api),
      {
        method: req.method,
        headers: req.headers,
      },
      (response) => {
        res.writeHead(response.statusCode, response.headers);
        response.pipe(res);
      },
    );
    upstream.on('error', () => {
      if (!res.headersSent) res.writeHead(502);
      res.end();
    });
    res.on('close', () => upstream.destroy());
    req.pipe(upstream);
  });
}

async function main() {
  if (
    process.env.GLYPH_DATABASE_TESTS !== '1' ||
    process.env.NODE_ENV === 'production'
  )
    throw new Error('Runtime checks require an isolated test environment');
  if (!process.env.CLERK_PUBLISHABLE_KEY || !process.env.CLERK_SECRET_KEY)
    throw new Error(
      'Configure valid Clerk test keys before runtime verification',
    );
  // Fresh output avoids accidentally validating an older successful build.
  if (!httpOnly) {
    currentStage = 'fresh production web build';
    await command(['--filter', '@workspace/glyph', 'run', 'build:artifact'], {
      NODE_ENV: 'production',
      PORT: '3000',
      BASE_PATH: '/',
    });
  }
  currentStage = 'disposable database setup';
  const database = await isolatedDatabase();
  let api, server;
  try {
    const schema = (await database.query('SELECT current_schema() AS name'))
      .rows[0].name;
    currentStage = 'isolated API startup';
    api = await startProcess(schema);
    if (httpOnly) {
      currentStage = 'HTTP contract suite';
      await runHttpContracts({ base: api.base, command });
      console.log(
        'Isolated HTTP contract gate passed: real API auth, disposable schema, no Preview dependency.',
      );
      return;
    }
    currentStage = 'production web harness startup';
    const web = createProductionApp({
      root: fileURLToPath(
        new URL('../artifacts/glyph/dist/public/', import.meta.url),
      ),
    });
    server = proxy(api.base, web);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}`;
    currentStage = 'HTTP, smoke, and production-document checks';
    await runRuntimeProbes({ base, command });
    console.log(
      'Isolated runtime gate passed: fresh compiled web, real API auth, HTTP and smoke.',
    );
  } finally {
    if (server) {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
    if (api) await api.stop();
    await database.close();
  }
}

main().catch((error) => {
  console.error(
    error.message ===
      'Configure valid Clerk test keys before runtime verification'
      ? error.message
      : httpOnly
        ? `Isolated HTTP contract gate failed during ${currentStage}; API contract acceptance is not established.`
        : `Isolated runtime gate failed during ${currentStage}; release readiness is not established.`,
  );
  if (error instanceof Error && error.name === 'RuntimeSubprocessError')
    console.error(
      `Test subprocess exit: ${error.exitCode ?? 'no status'}${error.signal ? ` (${error.signal})` : ''}.`,
    );
  process.exitCode = 1;
});
