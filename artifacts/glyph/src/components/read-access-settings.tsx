import { useEffect, useState } from 'react';
import { useAuth } from '@clerk/react';
import {
  useListReadAccess,
  useCreateReadAccess,
  useRevokeReadAccess,
} from '@workspace/api-client-react';
import { errorText } from '@/lib/glyph';

export function ReadAccessSettings() {
  const { userId, isSignedIn } = useAuth();
  // Remount secret-bearing state on an account change.
  return isSignedIn ? <ReadAccessEditor key={userId} /> : null;
}
function ReadAccessEditor() {
  const { userId } = useAuth();
  const [label, setLabel] = useState('McpRib / Frevana');
  const [token, setToken] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [now, setNow] = useState(Date.now);
  const grants = useListReadAccess({
    query: {
      queryKey: ['read-access', userId],
      staleTime: 0,
      refetchInterval: 30000,
    },
  });
  const create = useCreateReadAccess({ mutation: { gcTime: 0 } });
  const revoke = useRevokeReadAccess();
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);
  async function issue() {
    setError('');
    setToken('');
    setCopied(false);
    setRevealed(false);
    try {
      const result = await create.mutateAsync({
        data: { label: label.trim() },
      });
      setToken(result.token);
      create.reset();
      await grants.refetch();
    } catch (e) {
      setError(errorText(e));
    }
  }
  async function remove(id: string) {
    setError('');
    try {
      await revoke.mutateAsync({ id });
      setToken('');
      revoke.reset();
      await grants.refetch();
    } catch (e) {
      setError(errorText(e));
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(token);
      setCopied(true);
    } catch {
      setError(
        'Clipboard access failed. Select and copy the credential manually.',
      );
    }
  }
  const pending = create.isPending || revoke.isPending;
  return (
    <section
      className="border border-border bg-card p-5 space-y-4"
      aria-labelledby="read-access-title"
    >
      <h2 id="read-access-title" className="font-semibold">
        External read-only connections
      </h2>
      <p className="text-sm text-muted-foreground">
        Authorize McpRib or another trusted service to read your message
        subjects, primary recipient addresses, contacts and activity metadata.
        No email bodies, Bcc lists, files, sending, booking or administrator
        access. Credentials expire after 30 days. Revoke access here at any
        time. This does not connect McpRib automatically.
      </p>
      <label className="block text-sm">
        Connection label
        <input
          className="mt-1 block w-full border border-input bg-background p-2"
          value={label}
          maxLength={80}
          onChange={(e) => setLabel(e.target.value)}
        />
      </label>
      <button
        className="bg-primary text-primary-foreground px-3 py-2 text-sm"
        disabled={
          pending || !label.trim() || grants.isPending || grants.isError
        }
        onClick={() => void issue()}
      >
        Create read-only credential
      </button>
      {token && (
        <div className="border border-primary p-3 space-y-2">
          <p className="text-sm">
            Shown once. Store this only in the receiving service&apos;s secure
            credential settings—not chat or a URL.
          </p>
          <label className="block text-sm">
            New credential
            <input
              aria-label="New read-only credential"
              type={revealed ? 'text' : 'password'}
              readOnly
              autoComplete="off"
              spellCheck={false}
              value={revealed ? token : '••••••••••••••••'}
              className="block w-full font-mono border border-input bg-background p-2"
            />
          </label>
          <button
            className="mr-4 text-sm underline"
            onClick={() => void copy()}
          >
            {copied ? 'Copied' : 'Copy credential'}
          </button>
          <button
            className="mr-4 text-sm underline"
            onClick={() => setRevealed(!revealed)}
          >
            {revealed ? 'Hide credential' : 'Reveal for manual copy'}
          </button>
          <button className="text-sm underline" onClick={() => setToken('')}>
            Dismiss credential
          </button>
        </div>
      )}
      {(error || grants.isError) && (
        <p role="alert" className="text-sm text-destructive">
          {error || errorText(grants.error)}
        </p>
      )}
      {grants.isPending ? (
        <p className="text-sm">Loading connections…</p>
      ) : grants.data?.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No external connections.
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {grants.data?.map((grant) => {
            const inactive =
              !!grant.revokedAt || new Date(grant.expiresAt).getTime() <= now;
            return (
              <li
                key={grant.id}
                className="py-3 flex items-center justify-between gap-3"
              >
                <div className="text-sm">
                  <strong>{grant.label}</strong>
                  <p className="text-xs text-muted-foreground">
                    {grant.revokedAt
                      ? 'Revoked'
                      : inactive
                        ? 'Expired'
                        : 'Active'}{' '}
                    · Expires {new Date(grant.expiresAt).toLocaleString()}
                  </p>
                </div>
                {!inactive && (
                  <button
                    disabled={pending}
                    className="text-sm underline"
                    onClick={() => void remove(grant.id)}
                  >
                    Revoke
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
