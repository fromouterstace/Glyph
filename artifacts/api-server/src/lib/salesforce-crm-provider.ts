import { z } from 'zod';
import { describedSalesforceObject, sfId } from './salesforce-field-metadata';
import { readSalesforceResource, SalesforceError } from './salesforce-provider';

export type CrmObject = 'Lead' | 'Opportunity';
const optionalFields: Record<CrmObject, string[]> = {
  Lead: [
    'Email',
    'Company',
    'Status',
    'IsConverted',
    'HasOptedOutOfEmail',
    'LastModifiedDate',
  ],
  Opportunity: [
    'StageName',
    'Amount',
    'CurrencyIsoCode',
    'CloseDate',
    'AccountId',
    'LastModifiedDate',
  ],
};
const pageSchema = z.object({
  records: z.array(z.record(z.string(), z.unknown())).max(2000),
  done: z.boolean(),
  totalSize: z.number().int().nonnegative(),
  nextRecordsUrl: z.string().optional(),
});
const cursorPattern =
  /^\/services\/data\/v66\.0\/query\/[A-Za-z0-9]{15,18}-[0-9]+$/;
const optionalText = z.string().max(1000).nullable();
const recordSchema = z.object({
  Id: z.string().regex(sfId),
  Name: z.string().min(1).max(1000),
  Email: z.string().max(254).nullable().optional(),
  Company: optionalText.optional(),
  Status: z.string().max(255).nullable().optional(),
  StageName: z.string().max(255).nullable().optional(),
  Amount: z.number().finite().nullable().optional(),
  CurrencyIsoCode: z.string().max(8).nullable().optional(),
  CloseDate: z.string().date().nullable().optional(),
  IsConverted: z.boolean().nullable().optional(),
  HasOptedOutOfEmail: z.boolean().nullable().optional(),
  LastModifiedDate: z.string().max(100).nullable().optional(),
  AccountId: z.string().regex(sfId).nullable().optional(),
  Account: z.object({ Name: optionalText }).nullable().optional(),
});

export async function crmSourceFields(objectType: CrmObject) {
  const metadata = await describedSalesforceObject(objectType);
  const readable = new Set(metadata.fields.map((field) => field.name));
  if (!readable.has('Id') || !readable.has('Name'))
    throw new SalesforceError('object_not_readable');
  const fields = [
    'Id',
    'Name',
    ...optionalFields[objectType].filter((field) => readable.has(field)),
  ];
  const omitted = optionalFields[objectType].filter(
    (field) => !readable.has(field),
  );
  if (objectType === 'Opportunity' && readable.has('AccountId')) {
    try {
      const account = await describedSalesforceObject('Account');
      if (account.fields.some((field) => field.name === 'Name'))
        fields.push('Account.Name');
      else omitted.push('Account.Name');
    } catch (error) {
      if (
        !(error instanceof SalesforceError) ||
        !['access_denied', 'object_not_readable'].includes(error.code)
      )
        throw error;
      omitted.push('Account.Name');
    }
  }
  return { fields, omitted };
}

export async function crmSourcePage(
  objectType: CrmObject,
  fields: string[],
  cursor: string | null,
) {
  assertCrmQuery(objectType, fields, cursor);
  const path =
    cursor ??
    `/services/data/v66.0/query?q=${encodeURIComponent(`SELECT ${fields.join(', ')} FROM ${objectType} ORDER BY Id`)}`;
  const page = pageSchema.parse(await readSalesforceResource(path));
  assertPageCursor(page, cursor);
  return {
    records: parsePageRecords(page.records, fields, objectType),
    done: page.done,
    nextCursor: page.nextRecordsUrl ?? null,
    expected: page.totalSize,
  };
}

function assertCrmQuery(
  objectType: CrmObject,
  fields: string[],
  cursor: string | null,
) {
  if (!['Lead', 'Opportunity'].includes(objectType))
    throw new SalesforceError('object_not_readable');
  if (cursor && !cursorPattern.test(cursor))
    throw new SalesforceError('invalid_crm_cursor');
  // Identifiers come exclusively from validated describe metadata, never a caller.
  if (
    !fields.length ||
    fields.some((field) => !/^[A-Za-z][A-Za-z0-9_]*(?:\.Name)?$/.test(field))
  )
    throw new SalesforceError('invalid_crm_fields');
}

function assertPageCursor(
  page: z.infer<typeof pageSchema>,
  cursor: string | null,
) {
  if (
    (!page.done &&
      (!page.nextRecordsUrl || !cursorPattern.test(page.nextRecordsUrl))) ||
    (page.done && page.nextRecordsUrl) ||
    page.nextRecordsUrl === cursor ||
    (!page.done && !page.records.length)
  )
    throw new SalesforceError('invalid_crm_cursor');
}

function parsePageRecords(
  rows: Record<string, unknown>[],
  fields: string[],
  objectType: CrmObject,
) {
  const seen = new Set<string>();
  return rows.map((raw) => {
    const record = parseRecord(raw, fields, objectType);
    if (seen.has(record.Id)) throw new SalesforceError('invalid_crm_record');
    seen.add(record.Id);
    return presentRecord(record, objectType);
  });
}
function parseRecord(
  raw: Record<string, unknown>,
  fields: string[],
  objectType: CrmObject,
) {
  for (const field of fields) {
    if (field !== 'Account.Name' && !Object.hasOwn(raw, field))
      throw new SalesforceError('incomplete_crm_record');
  }
  const selected = Object.fromEntries(
    fields
      .filter((field) => !field.includes('.'))
      .map((field) => [field, raw[field]]),
  );
  if (fields.includes('Account.Name')) selected.Account = raw.Account;
  const record = recordSchema.parse(selected);
  if (!record.Id.startsWith(objectType === 'Lead' ? '00Q' : '006'))
    throw new SalesforceError('invalid_crm_record');
  if (
    fields.includes('Account.Name') &&
    (!Object.hasOwn(raw, 'Account') ||
      (record.Account && !Object.hasOwn(record.Account, 'Name')))
  )
    throw new SalesforceError('incomplete_crm_record');
  return record;
}
function presentRecord(
  record: z.infer<typeof recordSchema>,
  objectType: CrmObject,
) {
  return {
    salesforceId: record.Id,
    name: record.Name,
    email: asNullable(record.Email),
    company: recordCompany(record, objectType),
    stage: recordStage(record, objectType),
    amount: formatAmount(record.Amount),
    currency: asNullable(record.CurrencyIsoCode),
    closeDate: asNullable(record.CloseDate),
    converted: asNullable(record.IsConverted),
    optedOut: asNullable(record.HasOptedOutOfEmail),
    modifiedAt: asNullable(record.LastModifiedDate),
  };
}

function recordCompany(
  record: z.infer<typeof recordSchema>,
  objectType: CrmObject,
) {
  return asNullable(
    objectType === 'Lead' ? record.Company : record.Account?.Name,
  );
}

function recordStage(
  record: z.infer<typeof recordSchema>,
  objectType: CrmObject,
) {
  return asNullable(
    objectType === 'Lead' ? record.Status : record.StageName,
  );
}

function asNullable<T>(value: T | null | undefined): T | null {
  return value ?? null;
}

function formatAmount(value: number | null | undefined) {
  return value == null ? null : String(value);
}

export function crmSyncError(error: unknown) {
  const code =
    error instanceof SalesforceError ? error.code : 'sync_unavailable';
  return {
    code,
    retryMs: Math.max(
      60_000,
      error instanceof SalesforceError ? error.retryAfter * 1000 : 60_000,
    ),
  };
}
