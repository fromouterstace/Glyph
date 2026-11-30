import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getGetSdrDraftQueryKey,
  useGetSdrDraft,
  useRetrySdrDraft,
  useUpdateSdrDraft,
  type SdrOutreachDraft,
} from '@workspace/api-client-react';
import { errorText, useSession } from '@/lib/glyph';
import { SDR_POLL_MS } from '@/lib/sdr';
import {
  editsError,
  editsFrom,
  httpStatus,
  isDraftPending,
  isDraftsKey,
  sameEdits,
  type DraftEdits,
} from '@/lib/sdr-outreach';

export const STALE_NOTICE =
  'This draft changed elsewhere (new revision or changed contacts). The latest version was loaded and your unsaved edits are kept. Review them and save again.';

function useDraftCache(id: string) {
  const qc = useQueryClient();
  const key = getGetSdrDraftQueryKey(id);
  return {
    put: (d: SdrOutreachDraft) => {
      qc.setQueryData(key, d);
      void qc.invalidateQueries({
        predicate: (x) => isDraftsKey(x.queryKey) && x.queryKey[0] !== key[0],
      });
    },
    refresh: () => qc.invalidateQueries({ queryKey: key }),
  };
}

/** Local edits survive polling and 409 refreshes until saved or discarded. */
export function useSdrDraft(id: string) {
  const { canRequest } = useSession();
  const cache = useDraftCache(id);
  const q = useGetSdrDraft(id, {
    query: {
      enabled: canRequest && !!id,
      queryKey: getGetSdrDraftQueryKey(id),
      refetchInterval: (query) =>
        isDraftPending(query.state.data) ? SDR_POLL_MS : false,
    },
  });
  const [edits, setEdits] = useState<DraftEdits | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const onError = (e: unknown) => {
    if (httpStatus(e) === 409) {
      setStale(true);
      setError(null);
      void cache.refresh();
    } else setError(errorText(e));
  };
  const upd = useUpdateSdrDraft({
    mutation: {
      onSuccess: (d) => {
        cache.put(d);
        setEdits(null);
        setStale(false);
        setError(null);
      },
      onError,
    },
  });
  const retry = useRetrySdrDraft({
    mutation: {
      onSuccess: (d) => {
        cache.put(d);
        setError(null);
      },
      onError,
    },
  });
  const d = q.data;
  const dirty = !!d && !!edits && !sameEdits(edits, editsFrom(d));
  const current = edits ?? (d ? editsFrom(d) : null);
  return {
    q,
    d,
    current,
    dirty,
    stale,
    error,
    validation: current ? editsError(current) : null,
    saving: upd.isPending,
    retrying: retry.isPending,
    edit: (next: DraftEdits) => setEdits(next),
    discard: () => {
      setEdits(null);
      setStale(false);
      setError(null);
    },
    save: () => {
      if (!d || !current || editsError(current)) return;
      setError(null);
      upd.mutate({ id, data: { revision: d.revision, ...current } });
    },
    retry: () => {
      if (!d) return;
      setError(null);
      retry.mutate({ id, data: { revision: d.revision, confirmed: true } });
    },
    applied: cache.put,
    conflict: () => onError({ status: 409 }),
    refresh: () => void cache.refresh(),
  };
}
export type DraftCtl = ReturnType<typeof useSdrDraft>;
