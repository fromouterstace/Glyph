import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  useGetSystemAccess,
  getGetSystemAccessQueryKey,
  useListSalesforceLeads,
  getListSalesforceLeadsQueryKey,
  useEnrollSalesforceLeads,
  getGetSequenceAnalyticsQueryKey,
  getGetSequenceQueryKey,
  getListContactsQueryKey,
} from '@workspace/api-client-react';
import { validTrackingOrigin } from '@/lib/tracking-origin';
import {
  isSelectionCurrent,
  mergeSelectionIds,
  toggleSelectionId,
} from '@/lib/audience-selection';

export function useSalesforceLeadPicker({
  userId,
  sequenceId,
}: {
  userId: string;
  sequenceId: string;
}) {
  const cache = useQueryClient();
  const searchInput = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState<{ search: string; after?: string }>({
    search: '',
  });
  const [selection, setSelection] = useState({
    scope: '',
    ids: [] as string[],
    confirmed: false,
  });
  const [message, setMessage] = useState<string | null>(null);
  const access = useGetSystemAccess({
    query: {
      queryKey: [...getGetSystemAccessQueryKey(), userId],
      retry: false,
    },
  });
  const admin =
    !!access.data?.isSystemAdmin && !access.isPending && !access.isError;
  const leads = useListSalesforceLeads(page, {
    query: {
      queryKey: [...getListSalesforceLeadsQueryKey(page), userId],
      enabled: admin,
      retry: false,
      refetchOnWindowFocus: false,
    },
  });
  const enroll = useEnrollSalesforceLeads();
  const scope = leads.data?.organizationId ?? '';
  const lastOrganization = useRef(scope);
  useEffect(() => {
    if (scope && lastOrganization.current !== scope) {
      lastOrganization.current = scope;
      setSelection({ scope, ids: [], confirmed: false });
      setMessage(null);
    }
  }, [scope]);
  const selected = isSelectionCurrent(selection, { scope })
    ? selection.ids
    : [];
  const confirmed =
    isSelectionCurrent(selection, { scope }) && selection.confirmed;
  const busy = enroll.isPending;
  const origin = globalThis.location?.origin ?? '';
  const preview = !validTrackingOrigin(origin, origin);
  const unavailable = leads.isError || leads.isFetching || !leads.data;
  function toggle(id: string) {
    setSelection({
      scope,
      confirmed: false,
      ids: toggleSelectionId(selected, id),
    });
  }
  function selectAll(ids: string[]) {
    setSelection({
      scope,
      confirmed: false,
      ids: mergeSelectionIds(selected, ids, 50),
    });
  }
  function clearSelection() {
    setSelection({ scope, confirmed: false, ids: [] });
  }
  function confirm(value: boolean) {
    setSelection({ scope, ids: selected, confirmed: value });
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (
      preview ||
      !admin ||
      !scope ||
      !selected.length ||
      !confirmed ||
      unavailable ||
      busy
    )
      return;
    setMessage(null);
    enroll.mutate(
      {
        data: {
          sequenceId,
          organizationId: scope,
          leadIds: selected,
          permissionConfirmed: true,
        },
      },
      {
        onSuccess: (result) => {
          setMessage(
            `Imported ${result.imported} new contacts. Enrolled ${result.enrolled}; skipped ${result.skipped} duplicates.`,
          );
          setSelection({ scope, ids: [], confirmed: false });
          void cache.invalidateQueries({
            queryKey: getGetSequenceQueryKey(sequenceId),
          });
          void cache.invalidateQueries({
            queryKey: getGetSequenceAnalyticsQueryKey(sequenceId),
          });
          void cache.invalidateQueries({
            queryKey: getListContactsQueryKey(),
          });
        },
      },
    );
  }
  function find(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    // A clicked submit button loses focus when the fetch disables it.
    // Return focus before that render so subsequent keystrokes remain usable.
    searchInput.current?.focus({ preventScroll: true });
    setPage({ search: search.trim() });
    setSelection({ scope: '', ids: [], confirmed: false });
    setMessage(null);
    enroll.reset();
  }
  return {
    access,
    admin,
    searchInput,
    search,
    setSearch,
    page,
    setPage,
    message,
    leads,
    enroll,
    scope,
    selected,
    confirmed,
    busy,
    preview,
    unavailable,
    toggle,
    selectAll,
    clearSelection,
    confirm,
    submit,
    find,
  };
}

export type SalesforceLeadPickerState = ReturnType<
  typeof useSalesforceLeadPicker
>;
