import { useAuth } from '@clerk/react';
import { useSyncExternalStore } from 'react';
import { sessionHealth } from './session-health';
import { useQueryClient } from '@tanstack/react-query';
import {
  getGetOverviewQueryKey,
  getListActivityQueryKey,
  getGetSettingsQueryKey,
  getGetConnectionQueryKey,
} from '@workspace/api-client-react';
import { formatDistanceToNowStrict, format } from 'date-fns';

export const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');

export function useSession() {
  const { isLoaded, isSignedIn } = useAuth();
  const rejected = useSyncExternalStore(
    sessionHealth.subscribe,
    sessionHealth.getSnapshot,
    sessionHealth.getSnapshot,
  );
  return {
    isLoaded,
    isSignedIn: !!isSignedIn,
    canRequest: !!isSignedIn && !rejected,
  };
}

/** Poll every 10s only when an authenticated session exists. */
export function usePoll() {
  const { canRequest } = useSession();
  return canRequest ? 10_000 : (false as const);
}

export function useInvalidateAll() {
  const qc = useQueryClient();
  return () => {
    // TanStack keeps background-refetch errors in query state by default.
    // One prefix refresh covers both lists and details without cancelling and
    // immediately restarting the same active message request twice.
    void qc.invalidateQueries({
      predicate: (q) =>
        String(q.queryKey[0] ?? '').startsWith('/api/glyph/messages'),
    });
    void qc.invalidateQueries({ queryKey: getGetOverviewQueryKey() });
    void qc.invalidateQueries({ queryKey: getListActivityQueryKey() });
    void qc.invalidateQueries({ queryKey: getGetSettingsQueryKey() });
    void qc.invalidateQueries({ queryKey: getGetConnectionQueryKey() });
  };
}

function responseErrorMessage(data: unknown) {
  const d = data as Record<string, unknown> | null | undefined;
  return (
    (d && typeof d === 'object' && (d.error || d.message || d.detail)) ||
    undefined
  );
}

export function errorText(err: unknown): string {
  const e = err as { status?: number; data?: unknown; message?: string } | null;
  const msg = responseErrorMessage(e?.data);
  if (e?.status === 401) return 'Sign in to do that.';
  if (e?.status === 403)
    return typeof msg === 'string'
      ? msg
      : 'Connect your own Gmail account from the Gmail page to send.';
  if (typeof msg === 'string') return msg;
  return e?.message ?? 'Something went wrong.';
}

export function ago(iso: string | null | undefined) {
  if (!iso) return '—';
  return formatDistanceToNowStrict(new Date(iso), { addSuffix: true });
}
export function stamp(iso: string | null | undefined) {
  if (!iso) return '—';
  return format(new Date(iso), 'MMM d, HH:mm');
}
export function pct(n: number) {
  return `${n.toFixed(1)}%`;
}
export function initials(name: string, email: string) {
  const s = (name || email || '?').trim();
  const p = s.split(/[\s@.]+/).filter(Boolean);
  return ((p[0]?.[0] ?? '') + (p[1]?.[0] ?? '')).toUpperCase() || '?';
}
