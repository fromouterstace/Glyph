import type { SalesforceLead } from '@workspace/api-client-react';

export type AudienceSelectionIdentity = {
  scope: string;
  userId?: string;
  organizationId?: string;
};

export type LeadSelection = {
  scope: string;
  userId: string;
  organizationId: string;
  ids: string[];
  leadsById: Record<string, SalesforceLead>;
};

export function emptyLeadSelection(
  userId: string,
  organizationId: string,
): LeadSelection {
  return {
    scope: '',
    userId,
    organizationId,
    ids: [],
    leadsById: {},
  };
}

export function scopedLeadSelectionIds(
  selection: LeadSelection,
  userId: string,
  organizationId: string,
  scope: string,
) {
  return !!organizationId &&
    isSelectionCurrent(selection, { userId, organizationId, scope })
    ? selection.ids
    : [];
}

export function isSelectionCurrent(
  selection: AudienceSelectionIdentity,
  active: AudienceSelectionIdentity,
) {
  return (
    !!active.scope &&
    selection.scope === active.scope &&
    (active.userId === undefined || selection.userId === active.userId) &&
    (active.organizationId === undefined ||
      selection.organizationId === active.organizationId)
  );
}

export function toggleSelectionId(
  ids: string[],
  id: string,
  key: (value: string) => string = (value) => value,
) {
  const target = key(id);
  return ids.some((value) => key(value) === target)
    ? ids.filter((value) => key(value) !== target)
    : [...ids, id];
}

export function mergeSelectionIds(
  current: string[],
  incoming: string[],
  limit: number,
  key: (value: string) => string = (value) => value,
  duplicate: 'keep-first' | 'replace' = 'keep-first',
) {
  const values = new Map(current.map((id) => [key(id), id] as const));
  for (const id of incoming) {
    const identity = key(id);
    if (values.has(identity)) {
      if (duplicate === 'replace') values.set(identity, id);
    } else {
      if (values.size >= limit) break;
      values.set(identity, id);
    }
    if (values.size >= limit) break;
  }
  return [...values.values()];
}

/** Salesforce record identity can be compared by its canonical 15 characters. */
export function salesforceRecordIdKey(id: string) {
  return id.slice(0, 15);
}

export function toggleLeadSelection(input: {
  selection: LeadSelection;
  selectedIds: string[];
  id: string;
  maxLeads: number;
  userId: string;
  organizationId: string;
  scope: string;
  pageLeads?: SalesforceLead[];
}) {
  const {
    selection,
    selectedIds,
    id,
    maxLeads,
    userId,
    organizationId,
    scope,
    pageLeads,
  } = input;
  if (!organizationId || !userId) return null;
  const alreadySelected = selectedIds.includes(id);
  if (!alreadySelected && selectedIds.length >= maxLeads) return null;
  const leadsById = { ...selection.leadsById };
  const lead = pageLeads?.find((item) => item.id === id);
  if (alreadySelected) delete leadsById[id];
  else if (lead) leadsById[id] = lead;
  return {
    scope,
    userId,
    organizationId,
    ids: toggleSelectionId(selectedIds, id),
    leadsById,
  };
}

export function selectLeadPage(input: {
  selection: LeadSelection;
  selectedIds: string[];
  eligibleLeads: SalesforceLead[];
  maxLeads: number;
  userId: string;
  organizationId: string;
  scope: string;
}) {
  const {
    selection,
    selectedIds,
    eligibleLeads,
    maxLeads,
    userId,
    organizationId,
    scope,
  } = input;
  if (!organizationId) return selection;
  const ids = mergeSelectionIds(
    selectedIds,
    eligibleLeads.map((lead) => lead.id),
    maxLeads,
  );
  const leadsById = { ...selection.leadsById };
  for (const lead of eligibleLeads) {
    if (ids.includes(lead.id)) leadsById[lead.id] = lead;
  }
  return { scope, userId, organizationId, ids, leadsById };
}
