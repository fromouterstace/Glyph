import { useCheckMcpRibConnection } from '@workspace/api-client-react';
import { errorText } from '@/lib/glyph';

const statusLabel: Record<string, string> = {
  connected: 'Connected',
  unauthorized: 'Authentication rejected',
  unreachable: 'Unreachable',
  invalid_response: 'Unexpected response',
  misconfigured: 'Credential not configured',
};

const statusMessage: Record<string, string> = {
  connected: 'MCP-Rib responded to the read-only health check.',
  unauthorized:
    'MCP-Rib rejected the server credential. Update the Replit secret; do not paste it here.',
  unreachable: 'Glyph could not reach MCP-Rib. Try again later.',
  invalid_response:
    'MCP-Rib returned a response Glyph could not safely validate.',
  misconfigured: 'The server-side MCP-Rib credential is missing or malformed.',
};

export function McpRibConnection() {
  const check = useCheckMcpRibConnection();
  const result = check.data;
  const label = result
    ? statusLabel[result.status]
    : check.isPending
      ? 'Checking'
      : 'Not checked';

  return (
    <section
      className="space-y-3 border-t border-border pt-4"
      data-testid="mcp-rib-connection"
      aria-labelledby="mcp-rib-heading"
    >
      <div>
        <h3 id="mcp-rib-heading" className="font-display font-bold">
          MCP-Rib connection
        </h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Read-only health and tool discovery. Glyph does not invoke its data
          tools here.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <span
          className="font-mono text-xs"
          data-testid="mcp-rib-state"
          role="status"
        >
          {label}
        </span>
        <button
          type="button"
          data-testid="button-check-mcp-rib"
          disabled={check.isPending}
          onClick={() => check.mutate()}
          className="rounded-sm border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
        >
          {check.isPending
            ? 'Checking...'
            : result
              ? 'Check again'
              : 'Check connection'}
        </button>
      </div>
      {check.isError && (
        <p
          className="text-xs text-destructive"
          data-testid="mcp-rib-request-error"
        >
          {errorText(check.error)}
        </p>
      )}
      {result && (
        <div className="space-y-2 text-xs">
          <p data-testid="mcp-rib-message">{statusMessage[result.status]}</p>
          <p className="text-muted-foreground" data-testid="mcp-rib-checked-at">
            Last checked {new Date(result.checkedAt).toLocaleString()}
          </p>
          {result.bridgeStatus && (
            <p data-testid="mcp-rib-bridge-status">{result.bridgeStatus}</p>
          )}
          {result.tools.length > 0 && (
            <div>
              <p className="font-medium">Discovered tools</p>
              <ul className="mt-1 space-y-1">
                {result.tools.map((tool) => (
                  <li key={tool.name} data-testid="mcp-rib-tool">
                    <span className="font-mono">{tool.name}</span>
                    {tool.description && (
                      <span className="text-muted-foreground">
                        {' '}
                        — {tool.description}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
