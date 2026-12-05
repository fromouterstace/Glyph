import { useState } from 'react';
import { useAuth, useClerk } from '@clerk/react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getGetAccountSecurityQueryKey,
  useRevokeAccountSession,
  type SecuritySession,
} from '@workspace/api-client-react';
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { basePath, errorText } from '@/lib/glyph';

export function SecuritySessionLogout({
  session,
  offset,
}: {
  session: SecuritySession;
  offset: number;
}) {
  const { sessionId } = useAuth();
  const { signOut } = useClerk();
  const cache = useQueryClient();
  const revoke = useRevokeAccountSession({ mutation: { retry: false } });
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ended, setEnded] = useState(false);

  async function logout() {
    if (busy || session.status !== 'active') return;
    setBusy(true);
    setError(null);
    try {
      if (session.current) {
        if (!sessionId) throw new Error('Reload the page before logging out.');
        await signOut({ sessionId, redirectUrl: `${basePath}/sign-in` });
      } else {
        await revoke.mutateAsync({
          data: { sessionFingerprint: session.id, offset },
        });
        setEnded(true);
      }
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

  if (session.status !== 'active' || ended)
    return ended ? <span role="status">Session logged out.</span> : null;

  return (
    <AlertDialog open={open} onOpenChange={(value) => !busy && setOpen(value)}>
      <button
        type="button"
        className="ml-auto rounded-sm border border-border px-2.5 py-1 hover:bg-muted disabled:opacity-50"
        aria-label={
          session.current ? 'Log out this session' : 'Log out session'
        }
        onClick={() => {
          setError(null);
          setOpen(true);
        }}
        disabled={busy}
      >
        Log out
      </button>
      <AlertDialogContent>
        <AlertDialogTitle>
          Log out {session.current ? 'this' : 'the selected'} session?
        </AlertDialogTitle>
        <AlertDialogDescription>
          {session.current
            ? 'You will be signed out on this browser and returned to sign-in. Save any unsaved work first.'
            : 'That device will need to sign in again. Unsaved work on that device may be lost. This browser will stay signed in.'}{' '}
          This does not disconnect Gmail or revoke separate MCP access.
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
            onClick={() => void logout()}
          >
            {busy ? 'Logging out…' : 'Confirm log out'}
          </button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
