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
} from '@workspace/api-client-react';
import {
  EMPTY_SELECTION,
  REPORT_SELECTION_LIMIT,
  eligibleIds,
  pageMatches,
  reportIdentity,
  type ChosenReport,
  type ListPage,
  type Selection,
  type ServedPage,
} from '@/lib/salesforce-report-selection';
import {
  isSelectionCurrent,
  mergeSelectionIds,
  salesforceRecordIdKey,
  toggleSelectionId,
} from '@/lib/audience-selection';
import { validTrackingOrigin } from '@/lib/tracking-origin';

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
  let selected: string[] = [];
  let offset = 0;
  while (true) {
    const page = await fetchCompleteReportPage(
      report,
      organizationId,
      fingerprint,
      offset,
    );
    selected = mergeSelectionIds(
      selected,
      [...eligibleIds(page.recipients)],
      REPORT_SELECTION_LIMIT,
      salesforceRecordIdKey,
      'replace',
    );
    if (selected.length >= REPORT_SELECTION_LIMIT || page.nextOffset === null)
      return selected;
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
  const [listPage, setListPage] = useState<ListPage>({
    search: '',
    trail: [],
  });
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
  const current = isSelectionCurrent(selection, { scope });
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
      const ids = toggleSelectionId(v.selected, id, salesforceRecordIdKey);
      v.setSelection({
        scope: v.scope,
        confirmed: false,
        ids,
      });
    },
    selectAll() {
      if (v.unavailable || v.enroll.isPending || v.selectingAll || !v.data)
        return;
      const ids = mergeSelectionIds(
        v.selected,
        [...eligibleIds(v.data.recipients)],
        REPORT_SELECTION_LIMIT,
        salesforceRecordIdKey,
        'replace',
      );
      v.setSelection({
        scope: v.scope,
        confirmed: false,
        ids,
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
