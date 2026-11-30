const endpoint = 'https://mcp-rib.replit.app/api/mcp';
const protocolVersion = '2025-03-26';
const requestTimeoutMs = 12_000;
const responseLimitBytes = 64 * 1024;
const maxTools = 50;

export type McpRibStatus =
  'connected' | 'unauthorized' | 'unreachable' | 'invalid_response';

export type McpRibHealth = {
  status: McpRibStatus;
  checkedAt: string;
  detail: string;
  tools: Array<{ name: string; description: string }>;
};

class McpRibFailure extends Error {
  constructor(
    readonly status: Exclude<McpRibStatus, 'connected'>,
    message: string,
  ) {
    super(message);
  }
}

function object(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

async function boundedText(response: Response): Promise<string> {
  if (!response.body)
    throw new McpRibFailure('invalid_response', 'The server returned no body.');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > responseLimitBytes) {
        await reader.cancel();
        throw new McpRibFailure(
          'invalid_response',
          'The server response exceeded the safe size limit.',
        );
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(
    Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))),
  );
}

function parseMessage(body: string, contentType: string): unknown {
  let payload: string;
  if (contentType.includes('application/json')) {
    payload = body;
  } else if (contentType.includes('text/event-stream')) {
    const data = body
      .split(/\r?\n\r?\n/)
      .flatMap((event) =>
        event
          .split(/\r?\n/)
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5).trim())
          .filter(Boolean),
      )
      .join('\n');
    if (!data)
      throw new McpRibFailure(
        'invalid_response',
        'The server returned no MCP message.',
      );
    payload = data;
  } else {
    throw new McpRibFailure(
      'invalid_response',
      'The server returned an unsupported response type.',
    );
  }
  try {
    return JSON.parse(payload) as unknown;
  } catch {
    throw new McpRibFailure(
      'invalid_response',
      'The server returned malformed MCP data.',
    );
  }
}

function safeMessage(response: unknown, id: number) {
  const message = object(response);
  if (
    !message ||
    message.jsonrpc !== '2.0' ||
    message.id !== id ||
    object(message.error)
  )
    throw new McpRibFailure(
      'invalid_response',
      'The server returned an invalid MCP response.',
    );
  const result = object(message.result);
  if (!result)
    throw new McpRibFailure(
      'invalid_response',
      'The server returned an invalid MCP result.',
    );
  return result;
}

function safeTools(value: unknown) {
  if (!Array.isArray(value))
    throw new McpRibFailure(
      'invalid_response',
      'The server returned an invalid tool list.',
    );
  const tools: Array<{ name: string; description: string }> = [];
  for (const raw of value.slice(0, maxTools)) {
    const tool = object(raw);
    if (!tool || typeof tool.name !== 'string') continue;
    if (!/^[A-Za-z0-9_.-]{1,64}$/.test(tool.name)) continue;
    tools.push({
      name: tool.name,
      description: cleanDescription(
        typeof tool.description === 'string' ? tool.description : '',
      ),
    });
  }
  if (!tools.some((tool) => tool.name === 'bridge_status'))
    throw new McpRibFailure(
      'invalid_response',
      'The read-only bridge status tool was not available.',
    );
  return tools;
}

function cleanDescription(value: string) {
  let safe = '';
  for (const character of value) {
    const code = character.charCodeAt(0);
    safe += code < 32 || code === 127 ? ' ' : character;
  }
  return safe.trim().slice(0, 240);
}

function unauthorizedStatus(status: number): never {
  throw new McpRibFailure(
    'unauthorized',
    `MCP-Rib rejected the configured credential (HTTP ${status}). Update the server-side secret, then retry.`,
  );
}

function checkHttpStatus(response: Response, notification: boolean) {
  if (response.status === 401 || response.status === 403)
    unauthorizedStatus(response.status);
  if (response.status >= 300 && response.status < 400)
    throw new McpRibFailure(
      'invalid_response',
      'The fixed MCP-Rib endpoint redirected; redirects are not followed.',
    );
  if (notification && [202, 204].includes(response.status)) return;
  if (!response.ok)
    throw new McpRibFailure(
      'unreachable',
      `MCP-Rib returned HTTP ${response.status}.`,
    );
}

class McpRibClient {
  private sessionId: string | undefined;
  private requestId = 0;
  private readonly bearerToken: string;

  constructor(
    token: string,
    private readonly fetcher: typeof fetch,
    private readonly signal: AbortSignal,
  ) {
    this.bearerToken = token.replace(/^Bearer\s+/i, '').trim();
  }

  async rpc(
    method: string,
    params: Record<string, unknown> | undefined,
    notification = false,
  ): Promise<Record<string, unknown> | undefined> {
    this.requestId += 1;
    const requestId = this.requestId;
    const response = await this.send(requestId, method, params, notification);
    if (notification && [202, 204].includes(response.status)) return undefined;
    const contentType =
      response.headers.get('content-type')?.toLowerCase() ?? '';
    const body = await boundedText(response);
    if (notification && !body.trim()) return undefined;
    return safeMessage(parseMessage(body, contentType), requestId);
  }

  private async send(
    requestId: number,
    method: string,
    params: Record<string, unknown> | undefined,
    notification: boolean,
  ): Promise<Response> {
    let response: Response;
    try {
      response = await this.fetcher(endpoint, {
        method: 'POST',
        redirect: 'manual',
        cache: 'no-store',
        signal: this.signal,
        headers: {
          accept: 'application/json, text/event-stream',
          'content-type': 'application/json',
          authorization: `Bearer ${this.bearerToken}`,
          ...(this.sessionId ? { 'mcp-session-id': this.sessionId } : {}),
          ...(requestId > 1 ? { 'mcp-protocol-version': protocolVersion } : {}),
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          ...(notification ? {} : { id: requestId }),
          method,
          ...(params ? { params } : {}),
        }),
      });
    } catch {
      throw new McpRibFailure(
        'unreachable',
        'MCP-Rib could not be reached within the check window.',
      );
    }
    checkHttpStatus(response, notification);
    const rawSession = response.headers.get('mcp-session-id');
    if (rawSession) {
      if (rawSession.length > 256 || /[\r\n]/.test(rawSession))
        throw new McpRibFailure(
          'invalid_response',
          'The server returned an invalid session identifier.',
        );
      this.sessionId = rawSession;
    }
    return response;
  }
}

async function readBridgeStatus(client: McpRibClient) {
  const initialized = await client.rpc('initialize', {
    protocolVersion,
    capabilities: {},
    clientInfo: { name: 'glyph-mcp-rib-health', version: '1.0.0' },
  });
  if (
    !initialized ||
    typeof initialized.protocolVersion !== 'string' ||
    !object(initialized.capabilities) ||
    !object(initialized.serverInfo)
  )
    throw new McpRibFailure(
      'invalid_response',
      'MCP-Rib returned incomplete initialization data.',
    );
  await client.rpc('notifications/initialized', undefined, true);
  const listed = await client.rpc('tools/list', {});
  const tools = safeTools(listed?.tools);
  const bridge = await client.rpc('tools/call', {
    name: 'bridge_status',
    arguments: {},
  });
  if (!Array.isArray(bridge?.content) || bridge.isError === true)
    throw new McpRibFailure(
      'invalid_response',
      'The read-only bridge status check did not return a valid result.',
    );
  return tools;
}

function failureFor(error: unknown, timedOut: boolean) {
  if (error instanceof McpRibFailure) return error;
  return new McpRibFailure(
    timedOut ? 'unreachable' : 'invalid_response',
    timedOut
      ? 'MCP-Rib could not be reached within the check window.'
      : 'MCP-Rib returned an invalid response.',
  );
}

function health(
  status: McpRibStatus,
  checkedAt: string,
  detail: string,
  tools: McpRibHealth['tools'] = [],
): McpRibHealth {
  return { status, checkedAt, detail, tools };
}

export async function checkMcpRib(
  token: string | undefined,
  fetcher: typeof fetch = fetch,
  timeoutMs = requestTimeoutMs,
): Promise<McpRibHealth> {
  const checkedAt = new Date().toISOString();
  if (!token?.trim())
    return health(
      'unreachable',
      checkedAt,
      'The server-side MCP-Rib credential is not configured.',
    );
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const tools = await readBridgeStatus(
      new McpRibClient(token, fetcher, controller.signal),
    );
    return health(
      'connected',
      checkedAt,
      'Authenticated, discovered tools, and read-only bridge check succeeded.',
      tools,
    );
  } catch (error) {
    const failure = failureFor(error, controller.signal.aborted);
    return health(failure.status, checkedAt, failure.message);
  } finally {
    clearTimeout(timeout);
  }
}
