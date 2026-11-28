import { createHash } from 'node:crypto';
import { z } from 'zod';
import { SalesforceError, readSalesforceResource } from './salesforce-provider';
import { withSalesforceRead } from './salesforce-field-metadata';

export const reportIdPattern = /^00O[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?$/;
export const recipientIdPattern =
  /^(?:00Q|003)[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?$/;
const cellSchema = z.object({ value: z.unknown() });
const resultSchema = z.object({
  allData: z.boolean(),
  hasDetailRows: z.boolean(),
  hasExceededTabularRowLimit: z.boolean().optional(),
  reportMetadata: z.object({
    id: z.string().regex(reportIdPattern),
    name: z.string().max(255),
    reportFormat: z.enum(['TABULAR', 'SUMMARY', 'MATRIX']),
    detailColumns: z.array(z.string()).max(500),
  }),
  reportExtendedMetadata: z.object({
    detailColumnInfo: z.record(
      z.string(),
      z.object({
        entityColumnName: z.string().optional(),
      }),
    ),
  }),
  factMap: z.record(
    z.string(),
    z.object({
      rows: z
        .array(z.object({ dataCells: z.array(cellSchema).max(500) }))
        .max(2000)
        .optional(),
    }),
  ),
});

type ReportData = z.infer<typeof resultSchema>;
type RecipientColumn = { index: number; prefix: '00Q' | '003' };

function recipientColumns(data: ReportData): RecipientColumn[] {
  const columns: RecipientColumn[] = [];
  data.reportMetadata.detailColumns.forEach((name, index) => {
    const entity =
      data.reportExtendedMetadata.detailColumnInfo[name]?.entityColumnName;
    const key = (entity ?? name).toUpperCase().replaceAll('.', '_');
    if (key === 'LEAD_ID') columns.push({ index, prefix: '00Q' });
    else if (key === 'CONTACT_ID') columns.push({ index, prefix: '003' });
  });
  if (!columns.length)
    throw new SalesforceError('report_requires_recipient_id');
  return columns;
}

function reportRecipientIds(
  data: ReportData,
  columns: RecipientColumn[],
): string[] {
  const ids = new Map<string, string>();
  let rows = 0;
  for (const fact of Object.values(data.factMap)) {
    for (const row of fact.rows ?? []) {
      if (++rows > 10000) throw new SalesforceError('report_too_large');
      if (row.dataCells.length !== data.reportMetadata.detailColumns.length)
        throw new SalesforceError('invalid_report_row');
      for (const column of columns) {
        const id = row.dataCells[column.index].value;
        if (id == null || id === '') continue;
        if (
          typeof id !== 'string' ||
          !recipientIdPattern.test(id) ||
          !id.startsWith(column.prefix)
        )
          throw new SalesforceError('invalid_report_recipient');
        ids.set(id.slice(0, 15), id);
      }
    }
  }
  return [...ids.values()].sort();
}

function recipientFingerprint(recordIds: string[]) {
  return createHash('sha256')
    .update(JSON.stringify(recordIds.map((id) => id.slice(0, 15)).sort()))
    .digest('hex');
}

/** Resolve only explicit Lead/Contact ID columns, never email or arbitrary lookup cells. */
export function parseSalesforceReport(value: unknown, reportId: string) {
  const result = resultSchema.safeParse(value);
  if (!result.success) throw new SalesforceError('report_details_unavailable');
  const data = result.data;
  if (data.reportMetadata.id.slice(0, 15) !== reportId.slice(0, 15))
    throw new SalesforceError('report_identity_changed');
  if (!data.hasDetailRows)
    throw new SalesforceError('report_requires_detail_rows');
  const recordIds = reportRecipientIds(data, recipientColumns(data));
  return {
    reportId: data.reportMetadata.id,
    name: data.reportMetadata.name,
    recordIds,
    fingerprint: recipientFingerprint(recordIds),
    complete: data.allData && data.hasExceededTabularRowLimit !== true,
  };
}

export async function runSalesforceReport(
  reportId: string,
  organizationId: string,
) {
  if (!reportIdPattern.test(reportId))
    throw new SalesforceError('invalid_report_id');
  return withSalesforceRead(
    async () =>
      parseSalesforceReport(
        await readSalesforceResource(
          `/services/data/v66.0/analytics/reports/${reportId}?includeDetails=true`,
        ),
        reportId,
      ),
    organizationId,
  );
}
