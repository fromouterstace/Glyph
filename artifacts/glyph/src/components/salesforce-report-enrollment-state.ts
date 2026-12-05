import { useState, type FormEvent, type RefObject } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  useGetSystemAccess,
  getGetSystemAccessQueryKey,
  useListSalesforceReports,
  getListSalesforceReportsQueryKey,
  useGetSalesforceReportRecipients,
  getGetSalesforceReportRecipientsQueryKey,
  getSalesforceReportRecipients,
  useEnrollSalesforceReport,
  getGetSequenceAnalyticsQueryKey,
  getGetSequenceQueryKey,
  getListContactsQueryKey,
  type SalesforceReportPage,
  type SalesforceReportRecipient,
} from '@workspace/api-client-react';
import { validTrackingOrigin } from '@/lib/tracking-origin';

export const REPORT_SELECTION_LIMIT = 2000;

export type ChosenReport = { id: string; name: string; organizationId: string };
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
    rows.filter((r) => !r.disabledReason && r.email).map((r) => r.id),
  );
}

async function fetchCompleteReportPage(
  report: ChosenReport,
  organizationId: string | undefined,
  fingerprint: string,
  offset: number,
) {
  const page = await getSalesforceReportRecipients({
    reportId: report.id,
    organizationId: report.organizationId,
    offset,
    limit: REPORT_SELECTION_LIMIT,
  });
  if (
    !pageMatches(report, page, organizationId, offset) ||
    page.fingerprint !== fingerprint
  )
    throw new Error(
      'The Salesforce report changed while loading. Refresh it and select recipients again.',
    );
  if (!page.complete)
    throw new Error(
      'Salesforce returned partial report results. Refine the report before selecting everyone.',
    );
  return page;
}

async function collectReportEligibleIds(
  report: ChosenReport,
  organizationId: string | undefined,
  fingerprint: string,
) {
  const selected = new Map<string, string>();
  let offset = 0;
  while (true) {
    const page = await fetchCompleteReportPage(
      report,
      organizationId,
      fingerprint,
      offset,
    );
    for (const id of eligibleIds(page.recipients)) {
      selected.set(id.slice(0, 15), id);
      if (selected.size >= REPORT_SELECTION_LIMIT) break;
    }
    if (selected.size >= REPORT_SELECTION_LIMIT || page.nextOffset === null)
      return [...selected.values()];
    if (page.nextOffset <= offset || page.nextOffset > 10000)
      throw new Error(
        'Could not safely page through this Salesforce report. Refresh it and try again.',
      );
    offset = page.nextOffset;
  }
}

export function useAdminAccess(userId: string) {
  const access = useGetSystemAccess({
    query: {
      queryKey: [...getGetSystemAccessQueryKey(), userId],
      retry: false,
    },
  });
  const admin =
    !!access.data?.isSystemAdmin && !access.isPending && !access.isError;
  return { access, admin };
}

export function useReports(listPage: ListPage, userId: string, admin: boolean) {
  const params = {
    ...(listPage.search ? { search: listPage.search } : {}),
    ...(listPage.after ? { after: listPage.after } : {}),
  };
  return useListSalesforceReports(params, {
    query: {
      queryKey: [...getListSalesforceReportsQueryKey(params), userId],
      enabled: admin,
      retry: false,
      refetchOnWindowFocus: false,
    },
  });
}

export function useRecipients(
  report: ChosenReport | null,
  offset: number,
  userId: string,
  admin: boolean,
) {
  const params = {
    reportId: report?.id ?? '',
    organizationId: report?.organizationId ?? '',
    offset,
  };
  return useGetSalesforceReportRecipients(params, {
    query: {
      queryKey: [
        ...getGetSalesforceReportRecipientsQueryKey(params),
        userId,
        params.organizationId,
      ],
      enabled: admin && !!report,
      retry: false,
      refetchOnWindowFocus: false,
    },
  });
}

export function useEnrollmentView(userId: string) {
  const [listPage, setListPage] = useState<ListPage>({ search: '', trail: [] });
  const [report, setReport] = useState<ChosenReport | null>(null);
  const [offsets, setOffsets] = useState<number[]>([0]);
  const [selection, setSelection] = useState<Selection>(EMPTY_SELECTION);
  const [message, setMessage] = useState<string | null>(null);
  const [selectingAll, setSelectingAll] = useState(false);
  const offset = offsets[offsets.length - 1];
  const { access, admin } = useAdminAccess(userId);
  const reports = useReports(listPage, userId, admin);
  const recipients = useRecipients(report, offset, userId, admin);
  const enroll = useEnrollSalesforceReport();
  const data = recipients.data as ServedPage | undefined;
  const matches = pageMatches(
    report,
    data,
    reports.data?.organizationId,
    offset,
  );
  const scope = matches ? reportIdentity(data) : '';
  const current = !!scope && selection.scope === scope;
  const selected = current ? selection.ids : [];
  const unavailable =
    !matches ||
    recipients.isError ||
    recipients.isFetching ||
    reports.isError ||
    reports.isFetching;
  return {
    listPage,
    setListPage,
    report,
    setReport,
    offsets,
    setOffsets,
    offset,
    setSelection,
    message,
    setMessage,
    access,
    admin,
    reports,
    recipients,
    enroll,
    selectingAll,
    setSelectingAll,
    data: matches ? data : undefined,
    matches,
    scope,
    selected,
    confirmed: current && selection.confirmed,
    validSelected: selected,
    unavailable,
  };
}
export type View = ReturnType<typeof useEnrollmentView>;

export function isPreview() {
  const origin = globalThis.location?.origin ?? '';
  return !validTrackingOrigin(origin, origin);
}

export function canSubmit(v: View, preview: boolean) {
  return (
    !preview &&
    v.admin &&
    !!v.data &&
    v.validSelected.length > 0 &&
    v.validSelected.length <= REPORT_SELECTION_LIMIT &&
    v.confirmed &&
    !v.unavailable &&
    !v.enroll.isPending &&
    !v.selectingAll
  );
}

export function useHandlers(
  v: View,
  sequenceId: string,
  preview: boolean,
  searchInput: RefObject<HTMLInputElement | null>,
) {
  const cache = useQueryClient();
  function clear() {
    v.setSelection(EMPTY_SELECTION);
    v.setMessage(null);
    v.enroll.reset();
  }
  function onSuccess(result: {
    imported: number;
    enrolled: number;
    skipped: number;
  }) {
    v.setMessage(
      `Imported ${result.imported} new contacts. Enrolled ${result.enrolled}; skipped ${result.skipped}.`,
    );
    v.setSelection(EMPTY_SELECTION);
    void cache.invalidateQueries({
      queryKey: getGetSequenceQueryKey(sequenceId),
    });
    void cache.invalidateQueries({
      queryKey: getGetSequenceAnalyticsQueryKey(sequenceId),
    });
    void cache.invalidateQueries({ queryKey: getListContactsQueryKey() });
  }
  return {
    find(search: string) {
      if (v.enroll.isPending || v.selectingAll) return;
      searchInput.current?.focus({ preventScroll: true });
      v.setListPage({ search: search.trim(), trail: [] });
      v.setReport(null);
      v.setOffsets([0]);
      clear();
    },
    choose(next: ChosenReport) {
      if (v.enroll.isPending || v.selectingAll) return;
      v.setReport(next);
      v.setOffsets([0]);
      clear();
    },
    page(next: number | null) {
      v.setOffsets(
        next === null ? v.offsets.slice(0, -1) : [...v.offsets, next],
      );
      v.setMessage(null);
      v.enroll.reset();
    },
    toggle(id: string) {
      const target = id.slice(0, 15);
      const ids = v.selected.some((x) => x.slice(0, 15) === target)
        ? v.selected.filter((x) => x.slice(0, 15) !== target)
        : [...v.selected, id];
      v.setSelection({
        scope: v.scope,
        confirmed: false,
        ids: [...ids.values()],
      });
    },
    selectAll() {
      if (v.unavailable || v.enroll.isPending || v.selectingAll || !v.data)
        return;
      const ids = new Map(
        v.selected.map((id) => [id.slice(0, 15), id] as const),
      );
      for (const id of eligibleIds(v.data.recipients)) {
        ids.set(id.slice(0, 15), id);
        if (ids.size >= REPORT_SELECTION_LIMIT) break;
      }
      v.setSelection({
        scope: v.scope,
        confirmed: false,
        ids: [...ids.values()],
      });
    },
    async selectAllReport() {
      if (
        v.unavailable ||
        v.enroll.isPending ||
        v.selectingAll ||
        !v.report ||
        !v.data?.complete
      )
        return;
      const report = v.report;
      const fingerprint = v.data.fingerprint;
      v.setSelectingAll(true);
      v.enroll.reset();
      v.setMessage('Loading eligible recipients from every report page…');
      try {
        const ids = await collectReportEligibleIds(
          report,
          v.reports.data?.organizationId,
          fingerprint,
        );
        v.setSelection({
          scope: reportIdentity({
            organizationId: report.organizationId,
            reportId: report.id,
            fingerprint,
          }),
          ids,
          confirmed: false,
        });
        v.setMessage(
          ids.length === REPORT_SELECTION_LIMIT
            ? 'Selected the maximum 2,000 eligible people. Review the list and confirm permission before enrolling.'
            : `Selected ${ids.length} eligible people across the complete report. Review the list and confirm permission before enrolling.`,
        );
      } catch (error) {
        v.setMessage(
          error instanceof Error
            ? error.message
            : 'Could not read all report recipients. Refresh and try again.',
        );
      } finally {
        v.setSelectingAll(false);
      }
    },
    clearSelection() {
      if (v.unavailable || v.enroll.isPending || v.selectingAll) return;
      clear();
    },
    confirm(value: boolean) {
      v.setSelection({ scope: v.scope, ids: v.selected, confirmed: value });
    },
    submit(event: FormEvent) {
      event.preventDefault();
      if (!canSubmit(v, preview) || !v.data) return;
      v.setMessage(null);
      v.enroll.mutate(
        {
          reportId: v.data.reportId,
          data: {
            sequenceId,
            organizationId: v.data.organizationId,
            recipientIds: v.validSelected,
            fingerprint: v.data.fingerprint,
            permissionConfirmed: true,
          },
        },
        { onSuccess },
      );
    },
  };
}
