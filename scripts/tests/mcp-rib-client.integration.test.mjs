import { expect, test, vi } from 'vitest';
import { checkMcpRibConnection } from '../../artifacts/api-server/src/lib/mcp-rib.ts';

function jsonRpc(message, headers = {}, status = 200) {
  return new Response(JSON.stringify(message), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

function mcpServerFetch() {
  const calls = [];
  const fetch = vi.fn(async (_url, init) => {
    const message = JSON.parse(init.body);
    calls.push({ message, headers: new Headers(init.headers) });
    if (message.method === 'initialize')
      return jsonRpc(
        {
          jsonrpc: '2.0',
          id: 1,
          result: {
            protocolVersion: '2025-03-26',
            serverInfo: { name: 'McpRib', version: '1.0.0' },
            capabilities: { tools: {} },
          },
        },
        { 'mcp-session-id': 'test-mcp-session' },
      );
    if (message.method === 'notifications/initialized')
      return new Response(null, { status: 202 });
    if (message.method === 'tools/list')
      return jsonRpc({
        jsonrpc: '2.0',
        id: 2,
        result: {
          tools: [
            { name: 'bridge_status', description: 'Read bridge status.' },
            { name: 'glyph_request', description: 'Routes Glyph requests.' },
          ],
        },
      });
    if (message.method === 'tools/call')
      return jsonRpc({
        jsonrpc: '2.0',
        id: 3,
        result: {
          content: [
            { type: 'text', text: 'Raw provider details stay hidden.' },
          ],
        },
      });
    throw new Error('Unexpected MCP request');
  });
  return { calls, fetch };
}

test('performs MCP initialization and only calls the read-only bridge status tool', async () => {
  const { calls, fetch } = mcpServerFetch();
  const result = await checkMcpRibConnection('test-only-token', fetch);

  expect(result.status).toBe('connected');
  expect(result.tools.map((tool) => tool.name)).toEqual([
    'bridge_status',
    'glyph_request',
  ]);
  expect(result.bridgeStatus).toContain('succeeded');
  expect(result.bridgeStatus).not.toContain('Raw provider details');
  expect(calls.map(({ message }) => message.method)).toEqual([
    'initialize',
    'notifications/initialized',
    'tools/list',
    'tools/call',
  ]);
  expect(calls.at(-1).message.params.name).toBe('bridge_status');
  expect(
    calls.every(
      ({ headers }) =>
        headers.get('authorization') === 'Bearer test-only-token',
    ),
  ).toBe(true);
  expect(calls[1].headers.get('mcp-session-id')).toBe('test-mcp-session');
  expect(calls[1].headers.get('mcp-protocol-version')).toBe('2025-03-26');
  expect(result.checkedAt).toMatch(/Z$/);
});

test('classifies missing and rejected credentials without returning them', async () => {
  const absent = vi.fn();
  expect((await checkMcpRibConnection(undefined, absent)).status).toBe(
    'misconfigured',
  );
  expect(absent).not.toHaveBeenCalled();

  const rejected = await checkMcpRibConnection(
    'test-only-rejected-token',
    async () => new Response('denied', { status: 401 }),
  );
  expect(rejected.status).toBe('unauthorized');
  expect(JSON.stringify(rejected)).not.toContain('test-only-rejected-token');
});

test('rejects malformed protocol responses and missing bridge_status tools', async () => {
  const malformed = await checkMcpRibConnection('test-only-token', async () =>
    jsonRpc({ unexpected: true }),
  );
  expect(malformed.status).toBe('invalid_response');

  const server = mcpServerFetch();
  server.fetch.mockImplementation(async (_url, init) => {
    const message = JSON.parse(init.body);
    if (message.method === 'initialize')
      return jsonRpc({
        jsonrpc: '2.0',
        id: 1,
        result: {
          protocolVersion: '2025-03-26',
          serverInfo: { name: 'McpRib', version: '1.0.0' },
          capabilities: { tools: {} },
        },
      });
    if (message.method === 'notifications/initialized')
      return new Response(null, { status: 202 });
    return jsonRpc({
      jsonrpc: '2.0',
      id: 2,
      result: {
        tools: [{ name: 'glyph_request', description: 'Not called.' }],
      },
    });
  });
  expect(
    (await checkMcpRibConnection('test-only-token', server.fetch)).status,
  ).toBe('invalid_response');
});

test('reports transport failures as unreachable', async () => {
  const result = await checkMcpRibConnection('test-only-token', async () => {
    throw new Error('private transport details');
  });
  expect(result.status).toBe('unreachable');
  expect(JSON.stringify(result)).not.toContain('private transport details');
});
