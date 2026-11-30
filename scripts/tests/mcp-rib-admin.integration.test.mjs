import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest';
import { serviceHarness } from './helpers/service-harness.mjs';

const previousAdminEmails = process.env.GLYPH_ADMIN_EMAILS;
const previousToken = process.env.VALID_MCRIB_CONNECTOR_TOKEN;
let h;
let externalMethods;

beforeAll(async () => {
  process.env.GLYPH_ADMIN_EMAILS = 'admin@example.invalid';
  process.env.VALID_MCRIB_CONNECTOR_TOKEN = 'fixture-only-token';
  h = await serviceHarness();
});

afterAll(async () => {
  await h?.close();
  if (previousAdminEmails === undefined) delete process.env.GLYPH_ADMIN_EMAILS;
  else process.env.GLYPH_ADMIN_EMAILS = previousAdminEmails;
  if (previousToken === undefined)
    delete process.env.VALID_MCRIB_CONNECTOR_TOKEN;
  else process.env.VALID_MCRIB_CONNECTOR_TOKEN = previousToken;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test('only the authenticated admin can run the same-origin status check', async () => {
  const originalFetch = globalThis.fetch.bind(globalThis);
  externalMethods = [];
  vi.stubGlobal('fetch', async (url, init) => {
    if (String(url) !== 'https://mcp-rib.replit.app/api/mcp')
      return originalFetch(url, init);
    const request = JSON.parse(init.body);
    externalMethods.push(request.method);
    if (request.method === 'notifications/initialized')
      return new Response(null, { status: 202 });
    const result =
      request.method === 'initialize'
        ? {
            protocolVersion: '2025-03-26',
            capabilities: {},
            serverInfo: { name: 'fixture', version: '1' },
          }
        : request.method === 'tools/list'
          ? { tools: [{ name: 'bridge_status', description: 'Safe status.' }] }
          : { content: [{ type: 'text', text: 'sensitive fixture result' }] };
    return new Response(
      JSON.stringify({ jsonrpc: '2.0', id: request.id, result }),
      {
        status: 200,
        headers: { 'content-type': 'application/json' },
      },
    );
  });
  const anonymous = await h.request('/system/mcp-rib/check', {
    method: 'POST',
  });
  const regular = await h.request('/system/mcp-rib/check', {
    user: 'ordinary-user',
    method: 'POST',
  });
  const crossOrigin = await h.request('/system/mcp-rib/check', {
    user: 'system_admin',
    method: 'POST',
    headers: { origin: 'https://attacker.invalid' },
  });
  const admin = await h.request('/system/mcp-rib/check', {
    user: 'system_admin',
    method: 'POST',
  });
  const result = await admin.json();
  expect([anonymous.status, regular.status, crossOrigin.status]).toEqual([
    401, 403, 403,
  ]);
  expect(admin.status).toBe(200);
  expect(result.status).toBe('connected');
  expect(JSON.stringify(result)).not.toContain('sensitive fixture result');
  expect(externalMethods).toEqual([
    'initialize',
    'notifications/initialized',
    'tools/list',
    'tools/call',
  ]);
});

test('returns an actionable unauthorized state without upstream response data', async () => {
  const originalFetch = globalThis.fetch.bind(globalThis);
  vi.stubGlobal('fetch', async (url, init) =>
    String(url) === 'https://mcp-rib.replit.app/api/mcp'
      ? new Response('private upstream response', { status: 401 })
      : originalFetch(url, init),
  );
  const response = await h.request('/system/mcp-rib/check', {
    user: 'system_admin',
    method: 'POST',
  });
  const body = await response.json();
  expect(response.status).toBe(200);
  expect(body.status).toBe('unauthorized');
  expect(JSON.stringify(body)).not.toContain('private upstream response');
  expect(JSON.stringify(body)).not.toContain('fixture-only-token');
});
