import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  getGetSystemAccessQueryKey,
  getListSalesforceLeadsQueryKey,
  useGetSystemAccess,
  useListSalesforceLeads,
  type SalesforceLead,
} from '@workspace/api-client-react';

export type LeadSelection = {
  userId: string;
  organizationId: string;
  ids: string[];
  leadsById: Record<string, SalesforceLead>;
};

export type LeadPage = { search: string; after?: string };

const emptySelection = (
  userId: string,
  organizationId: string,
): LeadSelection => ({
  userId,
  organizationId,
  ids: [],
  leadsById: {},
});

function scopedIds(
  selection: LeadSelection,
  userId: string,
  organizationId: string,
) {
  const sameScope =
    selection.userId === userId && selection.organizationId === organizationId;
  return sameScope && !!organizationId ? selection.ids : [];
}

function useSalesforceQueries(userId: string, page: LeadPage) {
  const params = { ...page, source: 'mirror' as const };
  const access = useGetSystemAccess({
    query: {
      queryKey: [...getGetSystemAccessQueryKey(), userId],
      enabled: !!userId,
      retry: false,
      refetchOnWindowFocus: false,
    },
  });
  const admin =
    !!access.data?.isSystemAdmin && !access.isPending && !access.isError;
  const leads = useListSalesforceLeads(params, {
    query: {
      queryKey: [...getListSalesforceLeadsQueryKey(params), userId],
      enabled: admin,
      retry: false,
      refetchOnWindowFocus: false,
    },
  });
  return { access, admin, leads };
}

function useScopeReset(
  userId: string,
  organizationId: string,
  reset: (next: LeadSelection) => void,
) {
  const priorScope = useRef('');
  useEffect(() => {
    if (!userId || !organizationId) return;
    const scope = `${userId}:${organizationId}`;
    if (priorScope.current && scope !== priorScope.current) {
      reset(emptySelection(userId, organizationId));
    }
    priorScope.current = scope;
  }, [userId, organizationId, reset]);
}

export function useSequenceWizardLeads(userId: string, maxLeads: number) {
  const [searchText, setSearchText] = useState('');
  const [page, setPage] = useState<LeadPage>({ search: '' });
  const [selection, setSelection] = useState<LeadSelection>(
    emptySelection('', ''),
  );
  const { access, admin, leads } = useSalesforceQueries(userId, page);
  const organizationId =
    leads.data?.organizationId ?? selection.organizationId ?? '';
  const selectedIds = scopedIds(selection, userId, organizationId);
  const selectedLeads = selectedIds
    .map((id) => selection.leadsById[id])
    .filter((lead): lead is SalesforceLead => !!lead);
  const pageLeads = leads.data?.leads;
  const eligibleOnPage = useMemo(
    () => (pageLeads ?? []).filter((lead) => !lead.disabledReason),
    [pageLeads],
  );
  useScopeReset(userId, organizationId, setSelection);

  function toggleLead(id: string) {
    if (!organizationId || !userId) return false;
    const alreadySelected = selectedIds.includes(id);
    if (!alreadySelected && selectedIds.length >= maxLeads) return false;
    const leadsById = { ...selection.leadsById };
    const lead = pageLeads?.find((item) => item.id === id);
    if (alreadySelected) delete leadsById[id];
    else if (lead) leadsById[id] = lead;
    const ids = alreadySelected
      ? selectedIds.filter((value) => value !== id)
      : [...selectedIds, id];
    setSelection({ userId, organizationId, ids, leadsById });
    return true;
  }

  function selectEligiblePage() {
    const ids = [
      ...new Set([...selectedIds, ...eligibleOnPage.map((lead) => lead.id)]),
    ].slice(0, maxLeads);
    const leadsById = { ...selection.leadsById };
    for (const lead of eligibleOnPage) {
      if (ids.includes(lead.id)) leadsById[lead.id] = lead;
    }
    setSelection({ userId, organizationId, ids, leadsById });
  }

  function searchLeads(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSelection(emptySelection(userId, ''));
    setPage({ search: searchText.trim() });
  }

  function clearSelection() {
    setSelection(emptySelection(userId, organizationId));
  }

  return {
    access,
    admin,
    leads,
    page,
    setPage,
    searchText,
    setSearchText,
    organizationId,
    selectedIds,
    selectedLeads,
    eligibleOnPage,
    toggleLead,
    selectEligiblePage,
    searchLeads,
    clearSelection,
  };
}

export type SequenceWizardLeads = ReturnType<typeof useSequenceWizardLeads>;
