import { useQueryClient } from '@tanstack/react-query';
import {
  getGetOverviewQueryKey,
  getListActivityQueryKey,
  getGetSettingsQueryKey,
  getGetConnectionQueryKey,
} from '@workspace/api-client-react';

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
