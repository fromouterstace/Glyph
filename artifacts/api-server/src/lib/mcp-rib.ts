const MCP_RIB_ENDPOINT = 'https://mcp-rib.replit.app/api/mcp';
const REQUEST_TIMEOUT_MS = 8_000;
const RESPONSE_LIMIT_BYTES = 64 * 1024;
const TOOL_LIMIT = 50;

type McpRibStatus =
  | 'connected'
  | 'unauthorized'
  | 'unreachable'
  | 'invalid_response'
  | 'misconfigured';

type McpRibTool = { name: string; description: string };

export type McpRibConnectionStatus = {
  status: McpRibStatus;
  checkedAt: string;
  tools: McpRibTool[];
  bridgeStatus: string;
};

type JsonRpcResponse = {
  jsonrpc?: string;
  id?: string | number;
  result?: unknown;
  error?: unknown;
};

class McpRibUnauthorized extends Error {}
class McpRibUnreachable extends Error {}
class McpRibInvalidResponse extends Error {}

function result(
  status: McpRibStatus,
  tools: McpRibTool[] = [],
  bridgeStatus = '',
): McpRibConnectionStatus {
  return {
    status,
    checkedAt: new Date().toISOString(),
    tools,
    bridgeStatus: bridgeStatus.slice(0, 240),
  };
}

function safeText(value: unknown, maxLength: number) {
  if (typeof value !== 'string') return '';
  return [...value]
    .map((character) => {
      const code = character.codePointAt(0) ?? 0;
      return code < 32 || code === 127 ? ' ' : character;
    })
    .join('')
    .trim()
    .slice(0, maxLength);
}

async function readLimited(response: Response): Promise<string> {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const part = await reader.read();
    if (part.done) break;
    size += part.value.byteLength;
    if (size > RESPONSE_LIMIT_BYTES) {
      await reader.cancel();
      throw new McpRibInvalidResponse();
    }
    chunks.push(part.value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

function parseJsonRpc(text: string, contentType: string, id: number) {
  let candidates: string[];
  if (contentType.includes('text/event-stream')) {
    candidates = text
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim())
      .filter((line) => line && line !== '[DONE]');
  } else {
    candidates = [text];
  }

  for (const candidate of candidates) {
    try {
      const value = JSON.parse(candidate) as JsonRpcResponse;
      if (value.jsonrpc === '2.0' && value.id === id) return value;
    } catch {
      // Ignore unrelated SSE data frames; the expected response is checked below.
    }
  }
  throw new McpRibInvalidResponse();
}

function asResult(response: JsonRpcResponse) {
  if (
    response.error !== undefined ||
    !response.result ||
    typeof response.result !== 'object'
  ) {
    throw new McpRibInvalidResponse();
  }
  return response.result as Record<string, unknown>;
}

function discoveredTools(value: unknown): McpRibTool[] {
  if (
    !value ||
    typeof value !== 'object' ||
    !Array.isArray((value as { tools?: unknown }).tools)
  ) {
    throw new McpRibInvalidResponse();
  }
  return (value as { tools: unknown[] }).tools
    .slice(0, TOOL_LIMIT)
    .flatMap((tool) => {
      if (!tool || typeof tool !== 'object') return [];
      const item = tool as { name?: unknown; description?: unknown };
      const name = safeText(item.name, 100);
      if (!name) return [];
      return [{ name, description: safeText(item.description, 300) }];
    });
}

async function sendMcpRequest(
  token: string,
  sessionId: string | undefined,
  message: Record<string, unknown>,
  fetchImpl: typeof fetch,
  protocolVersion?: string,
): Promise<Response> {
  let response: Response;
  try {
    response = await fetchImpl(MCP_RIB_ENDPOINT, {
      method: 'POST',
      redirect: 'manual',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: {
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...(protocolVersion ? { 'MCP-Protocol-Version': protocolVersion } : {}),
        ...(sessionId ? { 'Mcp-Session-Id': sessionId } : {}),
      },
      body: JSON.stringify(message),
    });
  } catch {
    throw new McpRibUnreachable();
  }
  if (response.status === 401 || response.status === 403)
    throw new McpRibUnauthorized();
  if (response.redirected || response.status < 200 || response.status >= 300)
    throw new McpRibUnreachable();
  return response;
}

function responseSessionId(response: Response, previous?: string) {
  const sessionId = response.headers.get('mcp-session-id') ?? previous;
  if (sessionId && !/^[\x21-\x7e]{1,256}$/.test(sessionId))
    throw new McpRibInvalidResponse();
  return sessionId;
}

async function parseMcpResponse(response: Response, id: number) {
  let text: string;
  try {
    text = await readLimited(response);
  } catch (error) {
    if (error instanceof McpRibInvalidResponse) throw error;
    throw new McpRibUnreachable();
  }
  if (!text) throw new McpRibInvalidResponse();
  const payload = parseJsonRpc(
    text,
    response.headers.get('content-type')?.toLowerCase() ?? '',
    id,
  );
  return asResult(payload);
}

async function postJsonRpc(
  token: string,
  sessionId: string | undefined,
  message: Record<string, unknown>,
  fetchImpl: typeof fetch,
  protocolVersion?: string,
): Promise<{ result: Record<string, unknown>; sessionId?: string } | null> {
  const response = await sendMcpRequest(
    token,
    sessionId,
    message,
    fetchImpl,
    protocolVersion,
  );
  if (message.method === 'notifications/initialized') return null;
  return {
    result: await parseMcpResponse(response, Number(message.id)),
    sessionId: responseSessionId(response, sessionId),
  };
}

function normalizedToken(configuredToken: string | undefined) {
  const token = configuredToken?.trim().replace(/^Bearer\s+/i, '');
  return token && !/[\r\n]/.test(token) ? token : undefined;
}

async function initializeMcp(
  token: string,
  fetchImpl: typeof fetch,
): Promise<{ protocolVersion: string; sessionId?: string }> {
  const reply = await postJsonRpc(
    token,
    undefined,
    {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'Glyph', version: '1.0.0' },
      },
    },
    fetchImpl,
  );
  if (!reply) throw new McpRibInvalidResponse();
  const { protocolVersion, serverInfo } = reply.result;
  if (
    typeof protocolVersion !== 'string' ||
    !serverInfo ||
    typeof serverInfo !== 'object'
  )
    throw new McpRibInvalidResponse();
  return { protocolVersion, sessionId: reply.sessionId };
}

async function notifyInitialized(
  token: string,
  sessionId: string | undefined,
  protocolVersion: string,
  fetchImpl: typeof fetch,
) {
  await postJsonRpc(
    token,
    sessionId,
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    fetchImpl,
    protocolVersion,
  );
}

async function discoverMcpTools(
  token: string,
  sessionId: string | undefined,
  protocolVersion: string,
  fetchImpl: typeof fetch,
) {
  const reply = await postJsonRpc(
    token,
    sessionId,
    { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
    fetchImpl,
    protocolVersion,
  );
  if (!reply) throw new McpRibInvalidResponse();
  return {
    tools: discoveredTools(reply.result),
    sessionId: reply.sessionId ?? sessionId,
  };
}

async function checkBridgeStatus(
  token: string,
  sessionId: string | undefined,
  protocolVersion: string,
  fetchImpl: typeof fetch,
) {
  const reply = await postJsonRpc(
    token,
    sessionId,
    {
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'bridge_status', arguments: {} },
    },
    fetchImpl,
    protocolVersion,
  );
  if (!reply) throw new McpRibInvalidResponse();
  const callResult = reply.result;
  if (
    (callResult.isError !== undefined &&
      typeof callResult.isError !== 'boolean') ||
    (!Array.isArray(callResult.content) &&
      (!callResult.structuredContent ||
        typeof callResult.structuredContent !== 'object'))
  )
    throw new McpRibInvalidResponse();
  return callResult.isError === true
    ? 'MCP-Rib responded, but bridge_status reported an error.'
    : 'MCP-Rib connection and bridge_status check succeeded.';
}

async function runMcpRibCheck(
  token: string,
  fetchImpl: typeof fetch,
  discovered: McpRibTool[],
) {
  const initialized = await initializeMcp(token, fetchImpl);
  await notifyInitialized(
    token,
    initialized.sessionId,
    initialized.protocolVersion,
    fetchImpl,
  );
  const { tools, sessionId } = await discoverMcpTools(
    token,
    initialized.sessionId,
    initialized.protocolVersion,
    fetchImpl,
  );
  discovered.push(...tools);
  if (!tools.some((tool) => tool.name === 'bridge_status'))
    throw new McpRibInvalidResponse();
  const bridgeStatus = await checkBridgeStatus(
    token,
    sessionId,
    initialized.protocolVersion,
    fetchImpl,
  );
  return result('connected', tools, bridgeStatus);
}

function failureStatus(error: unknown, tools: McpRibTool[]) {
  if (error instanceof McpRibUnauthorized)
    return result(
      'unauthorized',
      [],
      'MCP-Rib rejected the server credential.',
    );
  if (error instanceof McpRibInvalidResponse)
    return result(
      'invalid_response',
      tools,
      'MCP-Rib returned an invalid or unsupported response.',
    );
  if (error instanceof McpRibUnreachable)
    return result('unreachable', [], 'Could not reach MCP-Rib.');
  return result('unreachable', [], 'Could not complete the MCP-Rib check.');
}

export async function checkMcpRibConnection(
  configuredToken: string | undefined,
  fetchImpl: typeof fetch = fetch,
): Promise<McpRibConnectionStatus> {
  const token = normalizedToken(configuredToken);
  if (!token)
    return result(
      'misconfigured',
      [],
      'The server credential is not configured.',
    );
  const discovered: McpRibTool[] = [];
  try {
    return await runMcpRibCheck(token, fetchImpl, discovered);
  } catch (error) {
    return failureStatus(error, discovered);
  }
}
