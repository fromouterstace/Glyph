import { useState, type FormEvent, type RefObject } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  useGetSystemAccess,
  getGetSystemAccessQueryKey,
  useListSalesforceReports,
  getListSalesforceReportsQueryKey,
  useGetSalesforceReportRecipients,
  getGetSalesforceReportRecipientsQueryKey,
  useEnrollSalesforceReport,
  getGetSequenceAnalyticsQueryKey,
  getGetSequenceQueryKey,
  getListContactsQueryKey,
  type SalesforceReportPage,
  type SalesforceReportRecipient,
} from '@workspace/api-client-react';
import { validTrackingOrigin } from '@/lib/tracking-origin';

export const REPORT_BATCH_LIMIT = 200;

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

export function pageIdentity(data: ServedPage, offset: number) {
  return `${data.organizationId}|${data.reportId}|${offset}|${data.fingerprint}`;
}

export function eligibleIds(rows: SalesforceReportRecipient[]) {
  return new Set(
    rows.filter((r) => !r.disabledReason && r.email).map((r) => r.id),
  );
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
  const scope = matches ? pageIdentity(data, offset) : '';
  const current = !!scope && selection.scope === scope;
  const selected = current ? selection.ids : [];
  const eligible = eligibleIds(matches ? data.recipients : []);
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
    data: matches ? data : undefined,
    matches,
    scope,
    selected,
    confirmed: current && selection.confirmed,
    validSelected: selected.filter((id) => eligible.has(id)),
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
    v.validSelected.length <= REPORT_BATCH_LIMIT &&
    v.confirmed &&
    !v.unavailable &&
    !v.enroll.isPending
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
      if (v.enroll.isPending) return;
      searchInput.current?.focus({ preventScroll: true });
      v.setListPage({ search: search.trim(), trail: [] });
      v.setReport(null);
      v.setOffsets([0]);
      clear();
    },
    choose(next: ChosenReport) {
      if (v.enroll.isPending) return;
      v.setReport(next);
      v.setOffsets([0]);
      clear();
    },
    page(next: number | null) {
      v.setOffsets(
        next === null ? v.offsets.slice(0, -1) : [...v.offsets, next],
      );
      clear();
    },
    toggle(id: string) {
      const ids = v.selected.includes(id)
        ? v.selected.filter((x) => x !== id)
        : [...v.selected, id];
      v.setSelection({ scope: v.scope, confirmed: false, ids });
    },
    selectAll() {
      if (v.unavailable || v.enroll.isPending || !v.data) return;
      const ids = [...eligibleIds(v.data.recipients)].slice(
        0,
        REPORT_BATCH_LIMIT,
      );
      v.setSelection({ scope: v.scope, confirmed: false, ids });
    },
    clearSelection() {
      if (v.unavailable || v.enroll.isPending) return;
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
