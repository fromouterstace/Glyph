import { createServer, request, Agent } from 'node:http';
import { createRequire } from 'node:module';
import { once } from 'node:events';
import { expect, test } from 'vitest';
import { clerkProxyOptions } from '../../artifacts/api-server/src/middlewares/clerkProxyMiddleware.ts';

const require = createRequire(
  new URL('../../artifacts/api-server/package.json', import.meta.url),
);
const { createProxyMiddleware } = require('http-proxy-middleware');

async function fixture() {
  const sockets = new Set();
  const counts = [];
  const upstream = createServer((_req, res) => {
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end('{"errors":[{"code":"session_not_found"}]}');
  });
  upstream.listen(0, '127.0.0.1');
  await once(upstream, 'listening');
  const options = clerkProxyOptions('test-only-placeholder');
  options.target = `http://127.0.0.1:${upstream.address().port}`;
  const original = options.on.proxyReq;
  options.on.proxyReq = (...args) => {
    original(...args);
    sockets.add(args[1].socket);
    counts.push(args[1].socket.listenerCount('timeout'));
  };
  const proxy = createProxyMiddleware(options);
  const server = createServer((req, res) => proxy(req, res, () => res.end()));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const agent = new Agent({ keepAlive: true, maxSockets: 1 });
  return {
    sockets,
    counts,
    request: () =>
      new Promise((resolve, reject) => {
        const req = request(
          {
            hostname: '127.0.0.1',
            port: server.address().port,
            agent,
            method: 'POST',
            path: '/api/__clerk/v1/client/sessions/synthetic/tokens',
            headers: { host: 'glyph.rocks', 'x-forwarded-proto': 'https' },
          },
          (res) => {
            const chunks = [];
            res.on('data', (chunk) => chunks.push(chunk));
            res.on('end', () =>
              resolve({
                status: res.statusCode,
                body: Buffer.concat(chunks).toString(),
              }),
            );
            res.on('error', reject);
          },
        );
        req.on('error', reject);
        req.end();
      }),
    close: async () => {
      agent.destroy();
      await Promise.all(
        [server, upstream].map(
          (item) =>
            new Promise((resolve) => {
              item.close(resolve);
              item.closeAllConnections();
            }),
        ),
      );
    },
  };
}

test('reused auth sockets do not accumulate timeout listeners or disguise rejected sessions', async () => {
  const f = await fixture();
  try {
    for (let i = 0; i < 30; i++) {
      const result = await f.request();
      expect(result.status).toBe(404);
      expect(JSON.parse(result.body).errors[0].code).toBe('session_not_found');
    }
    expect(f.sockets.size).toBe(1);
    expect(Math.max(...f.counts)).toBe(Math.min(...f.counts));
  } finally {
    await f.close();
  }
});
