import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  getGetSystemAccessQueryKey,
  getListSalesforceLeadsQueryKey,
  useGetSystemAccess,
  useListSalesforceLeads,
  type SalesforceLead,
} from '@workspace/api-client-react';
import { useSequenceWizardReports } from './use-sequence-wizard-reports';
import { verifiedSequenceSalesforceOrganization } from '@/lib/sequence-salesforce-organization';

export type LeadSelection = {
  scope: string;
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
  scope: '',
  userId,
  organizationId,
  ids: [],
  leadsById: {},
});

function scopedIds(
  selection: LeadSelection,
  userId: string,
  organizationId: string,
  scope: string,
) {
  const sameScope =
    selection.userId === userId &&
    selection.organizationId === organizationId &&
    selection.scope === scope;
  return sameScope && !!organizationId ? selection.ids : [];
}

function useSalesforceQueries(userId: string, page: LeadPage, source: string) {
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
      enabled: admin && source === 'mirror',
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
  selectionKey: string,
) {
  const priorScope = useRef('');
  useEffect(() => {
    if (!userId || !organizationId || !selectionKey) return;
    const scope = `${userId}:${organizationId}:${selectionKey}`;
    if (priorScope.current && scope !== priorScope.current) {
      reset(emptySelection(userId, organizationId));
    }
    priorScope.current = scope;
  }, [userId, organizationId, reset, selectionKey]);
}

export function useSequenceWizardLeads(userId: string, maxLeads: number) {
  const [source, setSource] = useState<'mirror' | 'report'>('mirror');
  const [searchText, setSearchText] = useState('');
  const [page, setPage] = useState<LeadPage>({ search: '' });
  const [selection, setSelection] = useState<LeadSelection>(
    emptySelection('', ''),
  );
  const {
    access,
    admin,
    leads: mirror,
  } = useSalesforceQueries(userId, page, source);
  const reports = useSequenceWizardReports(
    userId,
    admin && source === 'report',
  );
  const leads = source === 'mirror' ? mirror : reports.leads;
  const scope =
    source === 'mirror'
      ? 'mirror'
      : `${reports.chosen?.id ?? ''}:${reports.fingerprint}:${reports.complete}`;
  const observedOrganizationId =
    leads.data?.organizationId ?? selection.organizationId ?? '';
  const organizationId = verifiedSequenceSalesforceOrganization(
    observedOrganizationId,
  );
  const selectedIds = scopedIds(selection, userId, organizationId, scope);
  const selectedLeads = selectedIds
    .map((id) => selection.leadsById[id])
    .filter((lead): lead is SalesforceLead => !!lead);
  const pageLeads = leads.data?.leads;
  const eligibleOnPage = useMemo(
    () => (pageLeads ?? []).filter((lead) => !lead.disabledReason),
    [pageLeads],
  );
  useScopeReset(
    userId,
    organizationId,
    setSelection,
    source === 'mirror' || reports.fingerprint ? scope : '',
  );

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
    setSelection({ userId, organizationId, scope, ids, leadsById });
    return true;
  }

  function selectEligiblePage() {
    if (!organizationId) return;
    const ids = [
      ...new Set([...selectedIds, ...eligibleOnPage.map((lead) => lead.id)]),
    ].slice(0, maxLeads);
    const leadsById = { ...selection.leadsById };
    for (const lead of eligibleOnPage) {
      if (ids.includes(lead.id)) leadsById[lead.id] = lead;
    }
    setSelection({ userId, organizationId, scope, ids, leadsById });
  }

  function searchLeads(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSelection(emptySelection(userId, ''));
    setPage({ search: searchText.trim() });
  }

  function clearSelection() {
    setSelection(emptySelection(userId, organizationId));
  }

  function changeSource(next: 'mirror' | 'report') {
    clearSelection();
    setPage({ search: '' });
    setSource(next);
  }

  function chooseReport(id: string, name: string) {
    const org = reports.reports.data?.organizationId;
    if (!org) return;
    clearSelection();
    setPage({ search: '' });
    reports.setChosen({ id, name, organizationId: org });
  }

  function searchReports() {
    clearSelection();
    setPage({ search: '' });
    reports.setChosen(null);
    if (reports.search?.search === reports.text.trim() && !reports.search.after)
      void reports.reports.refetch();
    reports.setSearch({ search: reports.text.trim() });
  }

  return {
    observedOrganizationId,
    source,
    changeSource,
    reports,
    chooseReport,
    searchReports,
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
