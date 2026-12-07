import express from 'express';
import { once } from 'node:events';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { serviceHarness, edge } from './helpers/service-harness.mjs';

let h;
let server;
let base;
beforeAll(async () => {
  h = await serviceHarness();
  const { default: mailboxRouter } =
    await import('../../artifacts/api-server/src/routes/glyph.ts');
  const app = express();
  // Mount only the owning router: sibling order must not supply its children.
  app.use('/api', mailboxRouter);
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${server.address().port}/api/glyph`;
});
afterAll(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await h?.close();
});

for (const path of [
  '/contacts',
  '/companies',
  '/messages',
  '/activity',
  '/settings',
]) {
  test(`the owning router serves ${path} without sibling registration`, async () => {
    const response = await fetch(`${base}${path}`, {
      headers: { 'x-test-user': h.identity() },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toContain('no-store');
  });
}

for (const [method, path] of [
  ['GET', '/contacts'],
  ['GET', '/companies'],
  ['GET', '/messages'],
  ['GET', '/activity'],
  ['GET', '/settings'],
  ['GET', '/connection'],
  ['POST', '/native/prepare'],
  ['POST', '/label-import'],
  ['POST', '/messages'],
  ['POST', '/activity/read'],
  ['POST', '/messages/example/send'],
  ['PATCH', '/messages/example'],
  ['DELETE', '/messages/example'],
  ['PATCH', '/companies/example.com'],
]) {
  test(`the owning router denies anonymous ${method} ${path}`, async () => {
    const providerCalls = edge.proxy.mock.calls.length;
    const response = await fetch(`${base}${path}`, {
      method,
      headers: { 'x-glyph-owner': h.identity() },
    });
    expect(response.status).toBe(401);
    expect(edge.proxy.mock.calls).toHaveLength(providerCalls);
  });
}

for (const [method, path] of [
  ['POST', '/native/prepare'],
  ['POST', '/label-import'],
  ['PATCH', '/companies/example.com'],
]) {
  test(`cross-origin ${method} ${path} is denied before mailbox access`, async () => {
    const providerCalls = edge.proxy.mock.calls.length;
    const response = await fetch(`${base}${path}`, {
      method,
      headers: {
        'x-test-user': h.identity(),
        'x-test-session': 'fixture-session',
        origin: 'https://untrusted.example',
      },
    });
    expect(response.status).toBe(403);
    expect(edge.proxy.mock.calls).toHaveLength(providerCalls);
  });
}
