import { useState } from 'react';
import {
  useListSalesforceReports,
  getListSalesforceReportsQueryKey,
  useGetSalesforceReportRecipients,
  getGetSalesforceReportRecipientsQueryKey,
  type SalesforceLeadPage,
  type SalesforceReportPage,
} from '@workspace/api-client-react';

function matchedPage(
  page: SalesforceReportPage | undefined,
  chosen: { id: string; organizationId: string } | null,
  offset: number,
) {
  if (!page || !chosen) return undefined;
  return page.reportId === chosen.id &&
    page.organizationId === chosen.organizationId &&
    page.offset === offset
    ? page
    : undefined;
}

function leadPage(
  page: SalesforceReportPage | undefined,
): SalesforceLeadPage | undefined {
  if (!page) return undefined;
  return {
    organizationId: page.organizationId,
    leads: page.recipients.map((row) => ({
      ...row,
      disabledReason: reportDisabledReason(
        row.objectName,
        row.disabledReason,
        page.complete,
      ),
    })),
    nextAfter: page.nextOffset === null ? null : String(page.nextOffset),
  };
}

export function useSequenceWizardReports(
  userId: string,
  enabled: boolean,
  after?: string,
) {
  const [text, setText] = useState('');
  const [search, setSearch] = useState<{
    search: string;
    after?: string;
  } | null>(null);
  const [chosen, setChosen] = useState<{
    id: string;
    name: string;
    organizationId: string;
  } | null>(null);
  const params = search ?? {};
  const reports = useListSalesforceReports(params, {
    query: {
      queryKey: [...getListSalesforceReportsQueryKey(params), userId],
      enabled: enabled && search !== null,
      retry: false,
      refetchOnWindowFocus: false,
    },
  });
  const recipientParams = {
    reportId: chosen?.id ?? '',
    organizationId: chosen?.organizationId ?? '',
    offset: Number(after ?? 0),
    limit: 25,
  };
  const recipients = useGetSalesforceReportRecipients(recipientParams, {
    query: {
      queryKey: [
        ...getGetSalesforceReportRecipientsQueryKey(recipientParams),
        userId,
      ],
      enabled: enabled && !!chosen,
      retry: false,
      refetchOnWindowFocus: false,
    },
  });
  const page = matchedPage(recipients.data, chosen, recipientParams.offset);
  return {
    text,
    setText,
    search,
    setSearch,
    chosen,
    setChosen,
    reports,
    fingerprint: page?.fingerprint ?? '',
    complete: page?.complete,
    leads: { ...recipients, data: leadPage(page) },
  };
}

function reportDisabledReason(
  objectName: 'Lead' | 'Contact',
  disabledReason: string | null,
  complete: boolean,
) {
  if (!complete)
    return 'Partial report results: refine the Salesforce report before selecting recipients.';
  if (objectName === 'Contact')
    return 'Contact: use report enrollment on an existing group sequence. This creation workflow accepts Leads only.';
  return disabledReason;
}
