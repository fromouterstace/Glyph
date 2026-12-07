import { z } from 'zod';
import {
  readSalesforceResource,
  salesforceAction,
  salesforceIdentity,
  salesforceRequest,
  SalesforceError,
} from './salesforce-provider';
import type { SalesforceIdentity } from './salesforce-types';
import { sfId } from './salesforce-field-metadata';

const base = '/services/data/v66.0';
const leadSearchSchema = z.object({
  Id: z.string().regex(/^00Q[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?$/),
  Email: z.string().email().max(254),
  Company: z.string().max(255).nullable(),
  FirstName: z.string().max(100).nullable(),
  LastName: z.string().max(100),
  IsConverted: z.boolean(),
  ConvertedOpportunityId: z.string().regex(sfId).nullable().optional(),
});
const convertedLeadSchema = z.object({
  Id: z.string().regex(/^00Q[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?$/),
  IsConverted: z.boolean(),
  ConvertedOpportunityId: z.string().regex(sfId).nullable().optional(),
});
const leadDescriptionSchema = z.object({
  name: z.literal('Lead'),
  fields: z.array(
    z.object({
      name: z.string(),
      picklistValues: z
        .array(z.object({ value: z.string(), active: z.boolean() }))
        .optional(),
    }),
  ),
});
const convertedStatusesSchema = z.object({
  records: z.array(
    z.object({
      MasterLabel: z.string().min(1).max(255),
      IsConverted: z.boolean(),
    }),
  ),
});
const actionResponseSchema = z
  .array(
    z.object({
      isSuccess: z.boolean(),
      errors: z.array(z.unknown()),
    }),
  )
  .length(1);

export type BookedLeadConversion =
  | { status: 'converted'; opportunityId: string }
  | { status: 'already_converted'; opportunityId: string | null }
  | { status: 'no_match' }
  | { status: 'ambiguous' };

function soqlLiteral(value: string) {
  return value.replaceAll('\\', '\\\\').replaceAll("'", "\\'");
}

function opportunityName(
  lead: z.infer<typeof leadSearchSchema>,
  guestName: string,
) {
  const company = lead.Company?.trim();
  const person = [lead.FirstName?.trim(), lead.LastName.trim()]
    .filter(Boolean)
    .join(' ');
  return `${company || person || guestName} - Meeting`.slice(0, 120);
}

async function assertIdentity(expected: SalesforceIdentity) {
  const actual = await salesforceIdentity();
  if (
    actual.organizationId !== expected.organizationId ||
    actual.userId !== expected.userId
  )
    throw new SalesforceError('connection_changed');
}

async function exactEmailLeads(email: string, expected: SalesforceIdentity) {
  const escaped = soqlLiteral(email);
  const result = await salesforceRequest(
    `${base}/query?q=${encodeURIComponent(
      `SELECT Id, Email, Company, FirstName, LastName, IsConverted, ConvertedOpportunityId FROM Lead WHERE Email = '${escaped}' LIMIT 2`,
    )}`,
  );
  await assertIdentity(expected);
  if (
    !result.done ||
    !Array.isArray(result.records) ||
    result.records.length > 2
  )
    throw new SalesforceError('incomplete_lead_match');
  return result.records.map((record) => leadSearchSchema.parse(record));
}

async function readLeadConversion(leadId: string) {
  const result = convertedLeadSchema.parse(
    await readSalesforceResource(
      `${base}/sobjects/Lead/${leadId}?fields=Id,IsConverted,ConvertedOpportunityId`,
    ),
  );
  if (result.Id !== leadId) throw new SalesforceError('invalid_lead_result');
  return result;
}

async function convertedStatus(expected: SalesforceIdentity) {
  const description = leadDescriptionSchema.parse(
    await readSalesforceResource(`${base}/sobjects/Lead/describe`),
  );
  const statusField = description.fields.find(
    (field) => field.name === 'Status',
  );
  const activeValues = new Set(
    (statusField?.picklistValues ?? [])
      .filter((item) => item.active)
      .map((item) => item.value.toLowerCase()),
  );
  if (!activeValues.size)
    throw new SalesforceError('converted_status_unavailable');
  const query = await salesforceRequest(
    `${base}/query?q=${encodeURIComponent(
      'SELECT MasterLabel, IsConverted FROM LeadStatus WHERE IsConverted = true LIMIT 20',
    )}`,
  );
  await assertIdentity(expected);
  if (query.done !== true)
    throw new SalesforceError('incomplete_converted_statuses');
  const records = convertedStatusesSchema.parse(query).records;
  const status = records.find(
    (record) =>
      record.IsConverted &&
      activeValues.has(record.MasterLabel.trim().toLowerCase()),
  )?.MasterLabel;
  if (!status) throw new SalesforceError('converted_status_unavailable');
  return status;
}

/**
 * Convert only one exact-email, unconverted Lead. Salesforce's converted state
 * is the idempotency marker: retries inspect it before any further conversion.
 */
export async function convertLeadForBookedMeeting(
  email: string,
  guestName: string,
  expected: SalesforceIdentity,
): Promise<BookedLeadConversion> {
  assertBookingIdentity(email, guestName);
  await assertIdentity(expected);
  const leads = await exactEmailLeads(email, expected);
  const match = uniqueLeadResult(leads);
  if ('status' in match) return match;
  return convertMatchedLead(match.lead, guestName, expected);
}

function assertBookingIdentity(email: string, guestName: string) {
  if (
    !z.string().email().max(254).safeParse(email).success ||
    !guestName.trim() ||
    guestName.length > 120
  )
    throw new SalesforceError('invalid_booking_identity');
}

function uniqueLeadResult(
  leads: z.infer<typeof leadSearchSchema>[],
):
  | { status: 'no_match' }
  | { status: 'ambiguous' }
  | { status: 'already_converted'; opportunityId: string | null }
  | { lead: z.infer<typeof leadSearchSchema> } {
  if (!leads.length) return { status: 'no_match' };
  if (leads.length !== 1) return { status: 'ambiguous' };
  const lead = leads[0];
  if (lead.IsConverted)
    return {
      status: 'already_converted',
      opportunityId: lead.ConvertedOpportunityId ?? null,
    };
  return { lead };
}

async function convertMatchedLead(
  lead: z.infer<typeof leadSearchSchema>,
  guestName: string,
  expected: SalesforceIdentity,
): Promise<BookedLeadConversion> {
  const status = await convertedStatus(expected);
  await assertIdentity(expected);
  const actionFailure = await submitLeadConversion(lead, status, guestName);
  return confirmLeadConversion(lead.Id, actionFailure, expected);
}

async function submitLeadConversion(
  lead: z.infer<typeof leadSearchSchema>,
  status: string,
  guestName: string,
) {
  try {
    const raw = await salesforceAction(`${base}/actions/standard/convertLead`, {
      inputs: [
        {
          leadId: lead.Id,
          convertedStatus: status,
          doNotCreateOpportunity: false,
          opportunityName: opportunityName(lead, guestName),
          sendNotificationEmail: false,
        },
      ],
    });
    const parsed = actionResponseSchema.safeParse(raw);
    if (!parsed.success)
      return new SalesforceError('conversion_outcome_unknown');
    else if (!parsed.data[0].isSuccess || parsed.data[0].errors.length)
      return new SalesforceError('conversion_rejected');
  } catch (error) {
    return error instanceof SalesforceError
      ? error
      : new SalesforceError('conversion_outcome_unknown');
  }
  return null;
}

async function confirmLeadConversion(
  leadId: string,
  actionFailure: SalesforceError | null,
  expected: SalesforceIdentity,
): Promise<BookedLeadConversion> {
  await assertIdentity(expected);
  const confirmed = await readLeadConversion(leadId);
  if (confirmed.IsConverted) {
    if (!confirmed.ConvertedOpportunityId)
      throw new SalesforceError('converted_without_opportunity');
    return {
      status: actionFailure ? 'already_converted' : 'converted',
      opportunityId: confirmed.ConvertedOpportunityId,
    };
  }
  if (actionFailure) throw actionFailure;
  throw new SalesforceError('conversion_not_confirmed');
}
