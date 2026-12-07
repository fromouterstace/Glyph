import { z } from 'zod';
import { ListSalesforceLeadsResponse } from '@workspace/api-zod';
import { normalizeLead } from './crm-lead-validation';
import {
  describedSalesforceObject,
  invalidateSalesforceDescription,
  selectSalesforceFields,
} from './salesforce-field-metadata';
import {
  SalesforceError,
  salesforceIdentity,
  salesforceRequest,
} from './salesforce-provider';
import type { SalesforceIdentity } from './salesforce-types';
import {
  SalesforceTextError,
  collectSafeValue,
  recordLabel,
} from './salesforce-text-safety';

const fields =
  'Id, FirstName, LastName, Email, Company, IsConverted, HasOptedOutOfEmail';
type SalesforceLead = z.infer<
  typeof ListSalesforceLeadsResponse
>['leads'][number] & { salesforceFields?: Record<string, string | null> };
const leadRecord = z.object({
  Id: z.string().regex(/^00Q[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?$/),
  FirstName: z.string().max(100).nullable(),
  LastName: z.string().max(100),
  Email: z.string().max(254).nullable(),
  Company: z.string().max(255).nullable(),
  IsConverted: z.boolean(),
  HasOptedOutOfEmail: z.boolean(),
});
export function presentLead(value: unknown): SalesforceLead {
  const parsed = leadRecord.safeParse(value);
  if (!parsed.success) throw new SalesforceError('invalid_lead_result');
  const record = parsed.data;
  const lead = {
    id: record.Id,
    firstName: record.FirstName ?? '',
    lastName: record.LastName,
    email: (record.Email ?? '').trim().toLowerCase(),
    company: record.Company ?? '',
    disabledReason: null as string | null,
  };
  if (record.IsConverted) lead.disabledReason = 'Lead has been converted.';
  else if (record.HasOptedOutOfEmail)
    lead.disabledReason = 'Lead has opted out of email.';
  else {
    try {
      const clean = normalizeLead({
        firstName: lead.firstName,
        lastName: lead.lastName,
        email: lead.email,
        stage: null,
        notes: '',
      });
      Object.assign(lead, {
        firstName: clean.firstName,
        lastName: clean.lastName,
        email: clean.email,
      });
      if (/["\\]/.test(lead.email))
        throw new Error('Unsupported sequence address');
    } catch {
      lead.disabledReason =
        'Lead does not have a usable name or email address.';
    }
  }
  return lead;
}
function leadFieldValues(
  record: Record<string, unknown>,
  extras: string[],
  lead: SalesforceLead,
  unsafe: string[],
) {
  const values: Record<string, string | null> = {};
  for (const name of extras) {
    if (!Object.hasOwn(record, name))
      throw new SalesforceError('field_not_readable');
    values[name.toLowerCase()] = collectSafeValue(
      record[name],
      recordLabel(lead),
      name,
      unsafe,
    );
  }
  return values;
}
type LeadFieldSelection = string[] | { optional: string[] };
async function requestedLeadFields(
  selection: LeadFieldSelection,
  identity: SalesforceIdentity,
) {
  const required = Array.isArray(selection);
  const names = required ? selection : selection.optional;
  if (!names.length) return [];
  const metadata = await describedSalesforceObject(
    'Lead',
    required ? undefined : identity,
  );
  const readable = new Set(
    metadata.fields.map((field) => field.name.toLowerCase()),
  );
  return selectSalesforceFields(
    metadata.fields,
    required ? names : names.filter((name) => readable.has(name.toLowerCase())),
  );
}
async function readLeads(
  conditions: string,
  expectedOrganization?: string,
  extraFieldNames: LeadFieldSelection = [],
) {
  const identity = await salesforceIdentity();
  if (expectedOrganization && identity.organizationId !== expectedOrganization)
    throw new SalesforceError('organization_changed');
  try {
    const extras = await requestedLeadFields(extraFieldNames, identity);
    const selected = [
      ...new Set([
        ...fields.split(',').map((field) => field.trim()),
        ...extras,
      ]),
    ];
    const soql = `SELECT ${selected.join(', ')} FROM Lead ${conditions}`;
    const result = await salesforceRequest(
      `/services/data/v66.0/query?q=${encodeURIComponent(soql)}`,
    );
    if (!result.records || result.done !== true || result.records.length > 50)
      throw new SalesforceError('incomplete_lead_results');
    const unsafe: string[] = [];
    const leads = result.records.map((record) => {
      const lead = presentLead(record);
      if (extras.length)
        lead.salesforceFields = leadFieldValues(record, extras, lead, unsafe);
      return lead;
    });
    if (unsafe.length) throw new SalesforceTextError(unsafe);
    const after = await salesforceIdentity();
    if (
      after.organizationId !== identity.organizationId ||
      after.userId !== identity.userId
    )
      throw new SalesforceError('connection_changed');
    return { organizationId: identity.organizationId, leads };
  } catch (error) {
    invalidateSalesforceDescription('Lead', identity);
    throw error;
  }
}
export async function listSalesforceLeadPage(search: string, after?: string) {
  if (/\p{Cc}/u.test(search)) throw new SalesforceError('invalid_search');
  // Escape SOQL syntax and LIKE wildcards separately; no raw user expression.
  const literal = search
    .trim()
    .replaceAll('\\', '\\\\')
    .replaceAll("'", "\\'")
    .replaceAll('%', '\\%')
    .replaceAll('_', '\\_');
  const terms = ['IsConverted = false'];
  if (literal)
    terms.push(
      `(Name LIKE '%${literal}%' OR Email LIKE '%${literal}%' OR Company LIKE '%${literal}%')`,
    );
  if (after) terms.push(`Id > '${after}'`);
  const page = await readLeads(
    `WHERE ${terms.join(' AND ')} ORDER BY Id ASC LIMIT 26`,
  );
  if (page.leads.length > 26) throw new SalesforceError('invalid_lead_page');
  return {
    organizationId: page.organizationId,
    leads: page.leads.slice(0, 25),
    nextAfter: page.leads.length > 25 ? page.leads[24].id : null,
  };
}
export async function selectedSalesforceLeads(
  ids: string[],
  organizationId: string,
  extraFieldNames: LeadFieldSelection = [],
  allowIneligible = false,
) {
  // This module is also used independently of HTTP validation.
  if (
    !ids.length ||
    ids.length > 50 ||
    new Set(ids).size !== ids.length ||
    !ids.every((id) => /^00Q[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?$/.test(id))
  )
    throw new SalesforceError('invalid_lead_selection');
  const page = await readLeads(
    `WHERE Id IN (${ids.map((id) => `'${id}'`).join(',')}) LIMIT 50`,
    organizationId,
    extraFieldNames,
  );
  const returned = new Set(page.leads.map((lead) => lead.id.slice(0, 15)));
  if (
    returned.size !== ids.length ||
    page.leads.length !== ids.length ||
    !ids.every((id) => returned.has(id.slice(0, 15)))
  )
    throw new SalesforceError('selected_lead_missing');
  if (!allowIneligible && page.leads.some((lead) => lead.disabledReason))
    throw new SalesforceError('selected_lead_ineligible');
  return page.leads;
}
