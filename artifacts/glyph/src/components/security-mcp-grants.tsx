import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getGetAccountSecurityQueryKey,
  useRevokeAccountMcpClient,
  type SecurityMcpClient,
} from '@workspace/api-client-react';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { errorText } from '@/lib/glyph';

function fmt(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleString();
}

function grantLabel(count: number) {
  return count === 1 ? '1 active grant' : `${count} active grants`;
}

export function SecurityMcpGrants({
  clients,
}: {
  clients: SecurityMcpClient[];
}) {
  return (
    <div data-testid="section-mcp-grants">
      <h3 className="mb-2 font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
        MCP connections
      </h3>
      {clients.length === 0 ? (
        <div
          className="border border-dashed border-border p-4 text-center text-sm text-muted-foreground"
          data-testid="empty-mcp-grants"
        >
          No active MCP grants on your account.
        </div>
      ) : (
        <ul className="space-y-2">
          {clients.map((client) => (
            <McpClientRow key={client.clientId} client={client} />
          ))}
        </ul>
      )}
    </div>
  );
}

function McpClientRow({ client }: { client: SecurityMcpClient }) {
  const cache = useQueryClient();
  const revoke = useRevokeAccountMcpClient({ mutation: { retry: false } });
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [revokedCount, setRevokedCount] = useState<number | null>(null);

  async function confirmRevoke() {
    if (busy || revokedCount !== null) return;
    setBusy(true);
    setError(null);
    try {
      const result = await revoke.mutateAsync({
        data: { clientId: client.clientId },
      });
      setRevokedCount(result.revokedCount);
      setOpen(false);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
      void cache.invalidateQueries({
        queryKey: getGetAccountSecurityQueryKey(),
      });
    }
  }

  return (
    <li
      className="border border-border p-3 text-xs"
      data-testid={`row-mcp-client-${client.clientId}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium">{client.clientName}</span>
        <span className="rounded-sm border border-border px-1.5 py-0.5 font-mono text-[10px] uppercase text-muted-foreground">
          {grantLabel(client.activeGrantCount)}
        </span>
        {revokedCount !== null ? (
          <span role="status" className="ml-auto text-muted-foreground">
            Revoked {grantLabel(revokedCount)}.
          </span>
        ) : (
          <RevokeDialog
            client={client}
            open={open}
            busy={busy}
            error={error}
            onOpen={() => {
              setError(null);
              setOpen(true);
            }}
            onOpenChange={(next) => !busy && setOpen(next)}
            onConfirm={() => void confirmRevoke()}
          />
        )}
      </div>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 sm:grid-cols-[auto_1fr_auto_1fr]">
        <dt className="text-muted-foreground">Latest grant</dt>
        <dd>{fmt(client.latestGrantedAt) ?? 'unknown'}</dd>
        <dt className="text-muted-foreground">Permissions</dt>
        <dd className="break-all font-mono text-[11px]">
          {client.scopes.length > 0 ? client.scopes.join(', ') : 'none'}
        </dd>
      </dl>
    </li>
  );
}

function RevokeDialog({
  client,
  open,
  busy,
  error,
  onOpen,
  onOpenChange,
  onConfirm,
}: {
  client: SecurityMcpClient;
  open: boolean;
  busy: boolean;
  error: string | null;
  onOpen: () => void;
  onOpenChange: (next: boolean) => void;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <button
        type="button"
        className="ml-auto rounded-sm border border-border px-2.5 py-1 hover:bg-muted disabled:opacity-50"
        aria-label={`Revoke MCP access for ${client.clientName}`}
        onClick={onOpen}
        disabled={busy}
      >
        Revoke access
      </button>
      <AlertDialogContent>
        <AlertDialogTitle>
          Revoke MCP access for {client.clientName}?
        </AlertDialogTitle>
        <AlertDialogDescription>
          All {grantLabel(client.activeGrantCount)} for {client.clientName} on
          your account will stop working immediately. This does not delete any
          Glyph records or files, and does not affect other MCP clients or
          browser sessions. To reconnect later, {client.clientName} must be
          re-authorized with your approval.
        </AlertDialogDescription>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <button
            type="button"
            className="rounded-sm bg-destructive px-4 py-2 text-sm text-destructive-foreground disabled:opacity-50"
            disabled={busy}
            onClick={onConfirm}
          >
            {busy ? 'Revoking…' : 'Confirm revoke'}
          </button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
