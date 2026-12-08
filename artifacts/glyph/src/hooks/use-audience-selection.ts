import { useEffect, useRef, type Dispatch, type SetStateAction } from 'react';
import type { SalesforceLead } from '@workspace/api-client-react';
import {
  emptyLeadSelection,
  scopedLeadSelectionIds,
  selectLeadPage,
  toggleLeadSelection,
  type LeadSelection,
} from '@/lib/audience-selection';

export function useAudienceSelection({
  selection,
  setSelection,
  userId,
  organizationId,
  scope,
  resetKey,
  maxLeads,
  pageLeads,
  eligibleLeads,
}: {
  selection: LeadSelection;
  setSelection: Dispatch<SetStateAction<LeadSelection>>;
  userId: string;
  organizationId: string;
  scope: string;
  resetKey: string;
  maxLeads: number;
  pageLeads?: SalesforceLead[];
  eligibleLeads: SalesforceLead[];
}) {
  const priorScope = useRef('');
  useEffect(() => {
    if (!userId || !organizationId || !resetKey) return;
    const active = `${userId}:${organizationId}:${resetKey}`;
    if (priorScope.current && active !== priorScope.current) {
      setSelection(emptyLeadSelection(userId, organizationId));
    }
    priorScope.current = active;
  }, [userId, organizationId, resetKey, setSelection]);

  const selectedIds = scopedLeadSelectionIds(
    selection,
    userId,
    organizationId,
    scope,
  );
  const selectedLeads = selectedIds
    .map((id) => selection.leadsById[id])
    .filter((lead): lead is SalesforceLead => !!lead);

  function toggleLead(id: string) {
    const next = toggleLeadSelection({
      selection,
      selectedIds,
      id,
      maxLeads,
      userId,
      organizationId,
      scope,
      pageLeads,
    });
    if (!next) return false;
    setSelection(next);
    return true;
  }

  function selectEligiblePage() {
    setSelection(
      selectLeadPage({
        selection,
        selectedIds,
        eligibleLeads,
        maxLeads,
        userId,
        organizationId,
        scope,
      }),
    );
  }

  return {
    selectedIds,
    selectedLeads,
    toggleLead,
    selectEligiblePage,
    clearSelection() {
      setSelection(emptyLeadSelection(userId, organizationId));
    },
    clearForSearch() {
      setSelection(emptyLeadSelection(userId, ''));
    },
  };
}
