import { useUser } from '@clerk/react';
import {
  getGetSystemAccessQueryKey,
  useCheckMcpRibHealth,
  useGetSystemAccess,
  type McpRibHealth,
} from '@workspace/api-client-react';
import { errorText, useSession } from '@/lib/glyph';

const labels: Record<McpRibHealth['status'], string> = {
  connected: 'Connected',
  unauthorized: 'Unauthorized',
  unreachable: 'Unreachable',
  invalid_response: 'Invalid response',
};

export function McpRibSettings() {
  const { isSignedIn } = useSession();
  const { user } = useUser();
  const access = useGetSystemAccess({
    query: {
      enabled: isSignedIn,
      retry: false,
      staleTime: 60_000,
      queryKey: [...getGetSystemAccessQueryKey(), user?.id ?? 'signed-out'],
    },
  });
  const check = useCheckMcpRibHealth();
  if (!isSignedIn || !access.data?.isSystemAdmin) return null;
  const result = check.data;
  return (
    <section
      className="space-y-3 border border-border bg-card p-5"
      data-testid="settings-mcp-rib"
    >
      <h2 className="font-display text-lg font-bold">MCP-Rib connection</h2>
      <p className="text-sm text-muted-foreground">
        Checks the fixed MCP-Rib endpoint, discovers tool names and
        descriptions, and calls only the read-only bridge status tool. It does
        not call glyph_request or connect MCP tools to Claude.
      </p>
      {result && (
        <div className="space-y-2 text-sm" aria-live="polite">
          <p data-testid="mcp-rib-status">
            Status: <strong>{labels[result.status]}</strong>
          </p>
          <p data-testid="mcp-rib-detail">{result.detail}</p>
          <p className="text-xs text-muted-foreground">
            Last checked: {new Date(result.checkedAt).toLocaleString()}
          </p>
          {result.tools.length > 0 && (
            <ul className="space-y-1" data-testid="mcp-rib-tools">
              {result.tools.map((tool) => (
                <li key={tool.name}>
                  <span className="font-mono">{tool.name}</span>
                  {tool.description && ` — ${tool.description}`}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {check.isError && (
        <p role="alert" className="text-sm text-destructive">
          {errorText(check.error)}
        </p>
      )}
      <button
        type="button"
        data-testid="button-mcp-rib-check"
        disabled={check.isPending}
        onClick={() => check.mutate()}
        className="rounded-sm border border-border px-3 py-2 text-sm disabled:opacity-40"
      >
        {check.isPending
          ? 'Checking…'
          : result
            ? 'Check again'
            : 'Check connection'}
      </button>
    </section>
  );
}
