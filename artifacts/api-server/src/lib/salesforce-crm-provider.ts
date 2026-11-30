import { z } from 'zod';
import { describedSalesforceObject, sfId } from './salesforce-field-metadata';
import { readSalesforceResource, SalesforceError } from './salesforce-provider';
import {
  safeSalesforceSocialLink,
  safeSalesforceWebsite,
  salesforceCompanyIdentity,
  type CompanySocialPlatform,
} from './salesforce-company-data';

export type CrmObject = 'Lead' | 'Opportunity';
const optionalFields: Record<CrmObject, string[]> = {
  Lead: [
    'Title',
    'Phone',
    'Website',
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
const recordSchema = z
  .object({
    Id: z.string().regex(sfId),
    Name: z.string().min(1).max(1000),
    Email: z.string().max(254).nullable().optional(),
    Company: optionalText.optional(),
    Title: optionalText.optional(),
    Phone: optionalText.optional(),
    Website: optionalText.optional(),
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
  })
  .passthrough();

const socialPlatforms: CompanySocialPlatform[] = [
  'linkedin',
  'x',
  'facebook',
  'instagram',
  'youtube',
];

function companySocialFieldPlatform(name: string) {
  const value = name.toLowerCase().replace(/[^a-z0-9]+/g, ' ');
  if (!/\bcompany\b/.test(value)) return null;
  return (
    socialPlatforms.find((platform) => {
      const token =
        platform === 'x' ? /\b(x|twitter)\b/ : new RegExp(`\\b${platform}\\b`);
      return token.test(value);
    }) ?? null
  );
}

function readableCompanySocialFields(
  fields: Awaited<ReturnType<typeof describedSalesforceObject>>['fields'],
) {
  const selected: { platform: CompanySocialPlatform; name: string }[] = [];
  for (const field of fields) {
    // The API name must carry the company/platform meaning so the checkpointed
    // field list remains sufficient to interpret values on later pages.
    const platform = companySocialFieldPlatform(field.name);
    if (
      !platform ||
      (field.type !== 'url' &&
        !/\b(url|profile|social|link)\b/i.test(
          `${field.name} ${field.label}`.replace(/[^a-z0-9]+/gi, ' '),
        ))
    )
      continue;
    selected.push({ platform, name: field.name });
  }
  return selected.sort((a, b) => a.name.localeCompare(b.name));
}

export async function crmSourceFields(objectType: CrmObject) {
  const metadata = await describedSalesforceObject(objectType);
  const readable = new Set(metadata.fields.map((field) => field.name));
  if (!readable.has('Id') || !readable.has('Name'))
    throw new SalesforceError('object_not_readable');
  const companySocialFields =
    objectType === 'Lead' ? readableCompanySocialFields(metadata.fields) : [];
  const fields = [
    'Id',
    'Name',
    ...optionalFields[objectType].filter((field) => readable.has(field)),
    ...companySocialFields.map((field) => field.name),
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
    ...presentRelationship(record, objectType),
    ...presentCompanyFields(record, objectType),
    ...presentDealValues(record),
    converted: record.IsConverted ?? null,
    optedOut: record.HasOptedOutOfEmail ?? null,
    modifiedAt: record.LastModifiedDate ?? null,
  };
}

function presentCompanyFields(
  record: z.infer<typeof recordSchema>,
  objectType: CrmObject,
) {
  const website =
    objectType === 'Lead' ? safeSalesforceWebsite(record.Website) : '';
  const socialLinks =
    objectType === 'Lead' ? presentCompanySocialLinks(record) : [];
  const identity =
    objectType === 'Lead'
      ? salesforceCompanyIdentity(
          record.Company ?? null,
          record.Email ?? null,
          website,
        )
      : { key: null, domain: null, name: null };
  return {
    title: objectType === 'Lead' ? (record.Title ?? null) : null,
    phone: objectType === 'Lead' ? (record.Phone ?? null) : null,
    website,
    socialLinks,
    companyKey: identity.key,
    companyDomain: identity.domain,
    companyName: identity.name,
  };
}

function presentCompanySocialLinks(record: z.infer<typeof recordSchema>) {
  const links = new Map<
    CompanySocialPlatform,
    { platform: string; url: string }
  >();
  for (const [name, value] of Object.entries(record).sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    const platform = companySocialFieldPlatform(name);
    if (!platform || links.has(platform)) continue;
    const link = safeSalesforceSocialLink(platform, value);
    if (link) links.set(platform, link);
  }
  return [...links.values()];
}

function presentRelationship(
  record: z.infer<typeof recordSchema>,
  objectType: CrmObject,
) {
  return {
    email: record.Email ?? null,
    company:
      objectType === 'Lead'
        ? (record.Company ?? null)
        : (record.Account?.Name ?? null),
    stage:
      objectType === 'Lead'
        ? (record.Status ?? null)
        : (record.StageName ?? null),
  };
}

function presentDealValues(record: z.infer<typeof recordSchema>) {
  return {
    amount: record.Amount == null ? null : String(record.Amount),
    currency: record.CurrencyIsoCode ?? null,
    closeDate: record.CloseDate ?? null,
  };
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
