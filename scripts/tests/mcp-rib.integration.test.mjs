import { expect, test, vi } from 'vitest';
import { checkMcpRib } from '../../artifacts/api-server/src/lib/mcp-rib-health.ts';

const successResult = {
  protocolVersion: '2025-03-26',
  capabilities: {},
  serverInfo: { name: 'fixture', version: '1' },
};

function rpcResponse(id, result, headers = {}) {
  return new Response(JSON.stringify({ jsonrpc: '2.0', id, result }), {
    status: 200,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

function providerFixture() {
  const methods = [];
  const fetcher = vi.fn(async (url, init) => {
    expect(url).toBe('https://mcp-rib.replit.app/api/mcp');
    expect(init.redirect).toBe('manual');
    expect(init.cache).toBe('no-store');
    const request = JSON.parse(init.body);
    methods.push(request.method);
    if (request.method === 'initialize') {
      const message = JSON.stringify({
        jsonrpc: '2.0',
        id: request.id,
        result: successResult,
      });
      return new Response(`event: message\ndata: ${message}\n\n`, {
        status: 200,
        headers: {
          'content-type': 'text/event-stream',
          'mcp-session-id': 'session-fixture',
        },
      });
    }
    if (request.method !== 'initialize')
      expect(init.headers['mcp-session-id']).toBe('session-fixture');
    expect(init.headers.authorization).toBe('Bearer fixture-secret');
    if (request.method === 'notifications/initialized')
      return new Response(null, { status: 202 });
    if (request.method === 'tools/list')
      return rpcResponse(request.id, {
        tools: [
          { name: 'bridge_status', description: 'Read connection health.' },
          { name: 'glyph_request', description: 'Must not be called.' },
        ],
      });
    if (request.method === 'tools/call')
      expect(request.params.name).toBe('bridge_status');
    if (request.method === 'tools/call')
      return rpcResponse(request.id, {
        content: [{ type: 'text', text: 'private bridge payload' }],
      });
    throw new Error('Unexpected MCP method.');
  });
  return { fetcher, methods };
}

test('initializes, discovers tools, and calls bridge_status only', async () => {
  const fixture = providerFixture();
  const result = await checkMcpRib('fixture-secret', fixture.fetcher);
  expect(result.status).toBe('connected');
  expect(result.tools.map(({ name }) => name)).toEqual([
    'bridge_status',
    'glyph_request',
  ]);
  expect(fixture.methods).toEqual([
    'initialize',
    'notifications/initialized',
    'tools/list',
    'tools/call',
  ]);
  expect(JSON.stringify(result)).not.toContain('private bridge payload');
});

test('classifies rejected credentials without exposing them', async () => {
  const result = await checkMcpRib(
    'fixture-secret',
    async () => new Response('private provider response', { status: 401 }),
  );
  expect(result.status).toBe('unauthorized');
  expect(result.detail).toContain('Update the server-side secret');
  expect(JSON.stringify(result)).not.toContain('fixture-secret');
  expect(JSON.stringify(result)).not.toContain('private provider response');
});

test('classifies malformed JSON, missing bridge tools, and redirects safely', async () => {
  const malformed = await checkMcpRib(
    'fixture-secret',
    async () =>
      new Response('not json', {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
  );
  const redirected = await checkMcpRib(
    'fixture-secret',
    async () =>
      new Response(null, {
        status: 302,
        headers: { location: 'https://attacker.invalid' },
      }),
  );
  expect(malformed.status).toBe('invalid_response');
  expect(redirected.status).toBe('invalid_response');
});

test('rejects a response that exceeds the byte bound', async () => {
  const result = await checkMcpRib(
    'fixture-secret',
    async () =>
      new Response('x'.repeat(70_000), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
  );
  expect(result.status).toBe('invalid_response');
  expect(result.detail).toContain('safe size limit');
});

test('classifies network errors and timeouts as unreachable', async () => {
  const failed = await checkMcpRib('fixture-secret', async () => {
    throw new Error('provider internals');
  });
  const timedOut = await checkMcpRib(
    'fixture-secret',
    async (_url, init) =>
      new Promise((_resolve, reject) =>
        init.signal.addEventListener(
          'abort',
          () => reject(new Error('aborted')),
          { once: true },
        ),
      ),
    5,
  );
  expect(failed.status).toBe('unreachable');
  expect(timedOut.status).toBe('unreachable');
  expect(JSON.stringify(failed)).not.toContain('provider internals');
});
