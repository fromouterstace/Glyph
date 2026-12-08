import type {
  SalesforceReportPage,
  SalesforceReportRecipient,
} from '@workspace/api-client-react';

export const REPORT_SELECTION_LIMIT = 2000;

export type ChosenReport = {
  id: string;
  name: string;
  organizationId: string;
};
export type ListPage = { search: string; after?: string; trail: string[] };
export type Selection = { scope: string; ids: string[]; confirmed: boolean };
export type QueryView<T> = {
  data?: T;
  isPending: boolean;
  isFetching: boolean;
  isError: boolean;
  error: unknown;
  refetch: () => unknown;
};
/** Served page identity is part of the generated API contract. */
export type ServedPage = SalesforceReportPage;

export const EMPTY_SELECTION: Selection = {
  scope: '',
  ids: [],
  confirmed: false,
};

/** True only when the displayed page is exactly the one requested. */
export function pageMatches(
  report: ChosenReport | null,
  data: ServedPage | undefined,
  listOrganization: string | undefined,
  offset: number,
): data is ServedPage {
  if (!report || !data) return false;
  return (
    data.reportId === report.id &&
    data.organizationId === report.organizationId &&
    listOrganization === report.organizationId &&
    data.offset === offset
  );
}

export function reportIdentity(
  data: Pick<ServedPage, 'organizationId' | 'reportId' | 'fingerprint'>,
) {
  return `${data.organizationId}|${data.reportId}|${data.fingerprint}`;
}

export function eligibleIds(rows: SalesforceReportRecipient[]) {
  return new Set(
    rows.filter((row) => !row.disabledReason && row.email).map((row) => row.id),
  );
}
