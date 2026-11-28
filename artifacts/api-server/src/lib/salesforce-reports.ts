import { z } from 'zod';
import type { SalesforceReportEnrollment } from '@workspace/api-zod';
import { salesforceRequest, SalesforceError } from './salesforce-provider';
import { withSalesforceRead } from './salesforce-field-metadata';
import {
  runSalesforceReport,
  reportIdPattern,
  recipientIdPattern,
} from './salesforce-report-results';
import { selectedSalesforceContacts } from './salesforce-report-contacts';
import { selectedSalesforceLeads } from './salesforce-leads';
import { withOwnerTransaction } from './owner-database';
import { ownSequence, SequenceError } from './sequences';
import { prepareSequenceEnrollment } from './sequence-enrollment';
import { enrollFetchedSalesforceRecipients } from './salesforce-lead-enrollment';
import { referencedSalesforceFields } from './sequence-personalization';

const reportSchema = z.object({
  Id: z.string().regex(reportIdPattern),
  Name: z.string(),
  FolderName: z.string().nullable(),
});
export async function listSalesforceReports(search = '', after?: string) {
  if (
    search.length > 100 ||
    /[\p{Cc}]/u.test(search) ||
    (after && !reportIdPattern.test(after))
  )
    throw new SalesforceError('invalid_report_search');
  const literal = search.replace(/[\\'%_]/g, '\\$&');
  return withSalesforceRead(async (organizationId) => {
    const conditions = [
      search ? `Name LIKE '%${literal}%'` : '',
      after ? `Id > '${after}'` : '',
    ].filter(Boolean);
    const query = `SELECT Id, Name, FolderName FROM Report ${conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''} ORDER BY Id LIMIT 26`;
    const result = await salesforceRequest(
      `/services/data/v66.0/query?q=${encodeURIComponent(query)}`,
    );
    if (!result.records || result.done !== true || result.records.length > 26)
      throw new SalesforceError('incomplete_report_list');
    const reports = result.records.map((record) => reportSchema.parse(record));
    return {
      organizationId,
      reports: reports.slice(0, 25).map((report) => ({
        id: report.Id,
        name: report.Name,
        folder: report.FolderName ?? '',
      })),
      nextAfter: reports.length > 25 ? reports[24].Id : null,
    };
  });
}

async function reportRecipients(
  ids: string[],
  organizationId: string,
  fields: string[] = [],
  allowIneligible = false,
) {
  return withSalesforceRead(async () => {
    const leads = ids.filter((id) => id.startsWith('00Q'));
    const contacts = ids.filter((id) => id.startsWith('003'));
    const result = [
      ...(leads.length
        ? (
            await selectedSalesforceLeads(
              leads,
              organizationId,
              fields,
              allowIneligible,
            )
          ).map((lead) => ({ ...lead, objectName: 'Lead' as const }))
        : []),
      ...(contacts.length
        ? (
            await selectedSalesforceContacts(
              contacts,
              organizationId,
              fields,
              allowIneligible,
            )
          ).map((contact) => ({ ...contact, objectName: 'Contact' as const }))
        : []),
    ];
    return result;
  }, organizationId);
}

export async function salesforceReportPage(
  reportId: string,
  organizationId: string,
  offset = 0,
) {
  return withSalesforceRead(async () => {
    const report = await runSalesforceReport(reportId, organizationId);
    if (
      !Number.isInteger(offset) ||
      offset < 0 ||
      offset > 10000 ||
      (offset && offset >= report.recordIds.length)
    )
      throw new SalesforceError('report_page_changed');
    const ids = report.recordIds.slice(offset, offset + 50);
    const recipients = ids.length
      ? await reportRecipients(ids, organizationId, [], true)
      : [];
    return {
      organizationId,
      offset,
      reportId: report.reportId,
      name: report.name,
      fingerprint: report.fingerprint,
      complete: report.complete,
      returnedRecipients: report.recordIds.length,
      recipients,
      nextOffset: offset + 50 < report.recordIds.length ? offset + 50 : null,
    };
  }, organizationId);
}

export async function enrollSalesforceReport(
  ownerId: string,
  reportId: string,
  input: SalesforceReportEnrollment,
  origin: string,
) {
  if (
    !input.permissionConfirmed ||
    !input.recipientIds.length ||
    input.recipientIds.length > 50 ||
    input.recipientIds.some((id) => !recipientIdPattern.test(id)) ||
    new Set(input.recipientIds.map((id) => id.slice(0, 15))).size !==
      input.recipientIds.length
  )
    throw new SequenceError(
      400,
      'Select 1–50 distinct report recipients and confirm permission.',
    );
  const sequence = await withOwnerTransaction(ownerId, (tx) =>
    ownSequence(tx, ownerId, input.sequenceId),
  );
  if (sequence.status !== 'active')
    throw new SequenceError(
      409,
      'Activate this sequence before enrolling report recipients.',
    );
  const prepared = await prepareSequenceEnrollment(ownerId, origin);
  const recipients = await withSalesforceRead(async () => {
    const report = await runSalesforceReport(reportId, input.organizationId);
    if (report.fingerprint !== input.fingerprint)
      throw new SalesforceError('report_membership_changed');
    const members = new Set(report.recordIds.map((id) => id.slice(0, 15)));
    if (input.recipientIds.some((id) => !members.has(id.slice(0, 15))))
      throw new SalesforceError('recipient_not_in_report');
    return reportRecipients(
      input.recipientIds,
      input.organizationId,
      referencedSalesforceFields(sequence.steps),
    );
  }, input.organizationId);
  return enrollFetchedSalesforceRecipients(
    ownerId,
    input.sequenceId,
    sequence.steps,
    recipients,
    prepared,
  );
}
