import { useMemo, useState, type FormEvent } from 'react';
import {
  getGetSystemAccessQueryKey,
  getListSalesforceLeadsQueryKey,
  useGetSystemAccess,
  useListSalesforceLeads,
} from '@workspace/api-client-react';
import { useSequenceWizardReports } from './use-sequence-wizard-reports';
import { verifiedSequenceSalesforceOrganization } from '@/lib/sequence-salesforce-organization';
import {
  emptyLeadSelection,
  type LeadSelection,
} from '@/lib/audience-selection';
import { useAudienceSelection } from '@/hooks/use-audience-selection';

export type { LeadSelection } from '@/lib/audience-selection';

export type LeadPage = { search: string; after?: string };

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

export function useSequenceWizardLeads(userId: string, maxLeads: number) {
  const [source, setSource] = useState<'mirror' | 'report'>('mirror');
  const [searchText, setSearchText] = useState('');
  const [page, setPage] = useState<LeadPage>({ search: '' });
  const [selection, setSelection] = useState<LeadSelection>(() =>
    emptyLeadSelection('', ''),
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
  const pageLeads = leads.data?.leads;
  const eligibleOnPage = useMemo(
    () => (pageLeads ?? []).filter((lead) => !lead.disabledReason),
    [pageLeads],
  );
  const audience = useAudienceSelection({
    selection,
    setSelection,
    userId,
    organizationId,
    scope,
    resetKey: source === 'mirror' || reports.fingerprint ? scope : '',
    maxLeads,
    pageLeads,
    eligibleLeads: eligibleOnPage,
  });

  function searchLeads(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    audience.clearForSearch();
    setPage({ search: searchText.trim() });
  }

  const clearSelection = audience.clearSelection;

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
    selectedIds: audience.selectedIds,
    selectedLeads: audience.selectedLeads,
    eligibleOnPage,
    toggleLead: audience.toggleLead,
    selectEligiblePage: audience.selectEligiblePage,
    searchLeads,
    clearSelection,
  };
}

export type SequenceWizardLeads = ReturnType<typeof useSequenceWizardLeads>;
