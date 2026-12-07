import { z } from 'zod';
import {
  readSalesforceResource,
  salesforceIdentity,
  SalesforceError,
  updateSalesforceLeadStatus,
} from './salesforce-provider';
import type { SalesforceIdentity } from './salesforce-types';
import { emailedLeadIds, leadEmailCriteria } from './salesforce-lead-email';
import { sfId } from './salesforce-field-metadata';

type Lead = {
  salesforceId: string;
  stage: string | null;
  converted: boolean | null;
  modifiedAt?: string | null;
};
type Active = () => Promise<void>;
const untouched = new Set([
  'new',
  'open',
  'open - not contacted',
  'not contacted',
  'uncontacted',
]);
const isNew = (status: string | null) =>
  untouched.has(status?.trim().toLowerCase() ?? '');
const metadataSchema = z.object({
  updateable: z.boolean(),
  fields: z.array(
    z.object({
      name: z.string(),
      updateable: z.boolean().optional(),
      accessible: z.boolean().optional(),
      deprecatedAndHidden: z.boolean().optional(),
      picklistValues: z
        .array(z.object({ value: z.string(), active: z.boolean() }))
        .optional(),
    }),
  ),
});
const leadSchema = z.object({
  Id: z.string().regex(sfId),
  Status: z.string(),
  IsConverted: z.boolean(),
  LastModifiedDate: z
    .string()
    .refine((value) => Number.isFinite(Date.parse(value))),
});
async function contactedStatus(active: Active) {
  await active();
  const metadata = metadataSchema.parse(
    await readSalesforceResource('/services/data/v66.0/sobjects/Lead/describe'),
  );
  const readable = metadata.fields.filter(
    (field) => field.accessible !== false && !field.deprecatedAndHidden,
  );
  const status = readable.find((field) => field.name === 'Status');
  const values = status?.picklistValues?.filter((value) => value.active) ?? [];
  const target = ['contacted', 'working - contacted']
    .map(
      (name) =>
        values.find((value) => value.value.toLowerCase() === name)?.value,
    )
    .find(Boolean);
  if (
    !metadata.updateable ||
    !status?.updateable ||
    !target ||
    !['Id', 'IsConverted', 'LastModifiedDate'].every((name) =>
      readable.some((field) => field.name === name),
    )
  )
    throw new SalesforceError('lead_status_permission_required');
  return target;
}
async function sameIdentity(expected: SalesforceIdentity) {
  const current = await salesforceIdentity();
  if (
    current.organizationId !== expected.organizationId ||
    current.userId !== expected.userId
  )
    throw new SalesforceError('connection_changed');
}
async function readLead(id: string) {
  const current = leadSchema.parse(
    await readSalesforceResource(
      `/services/data/v66.0/sobjects/Lead/${id}?fields=Id,Status,IsConverted,LastModifiedDate`,
    ),
  );
  if (current.Id !== id) throw new SalesforceError('invalid_lead_update');
  return current;
}
async function promote(
  lead: Lead,
  target: string,
  identity: SalesforceIdentity,
  active: Active,
) {
  await active();
  const current = await readLead(lead.salesforceId);
  if (!current.IsConverted && isNew(current.Status)) {
    await active();
    await sameIdentity(identity);
    try {
      await updateSalesforceLeadStatus(
        current.Id,
        target,
        current.LastModifiedDate,
      );
    } catch (error) {
      if (!(error instanceof SalesforceError) || error.code !== 'lead_changed')
        throw error;
    }
  }
  await active();
  await sameIdentity(identity);
  const confirmed = await readLead(current.Id);
  lead.stage = confirmed.Status;
  lead.converted = confirmed.IsConverted;
  lead.modifiedAt = confirmed.LastModifiedDate;
  if (!confirmed.IsConverted && isNew(confirmed.Status))
    throw new SalesforceError('lead_status_unconfirmed');
}
/** Existing and new email activity is reconciled on each scan, without sending email. */
export async function contactEmailedLeads(
  leads: Lead[],
  identity: SalesforceIdentity,
  active: Active,
) {
  const candidates = leads.filter(
    (lead) => isNew(lead.stage) && lead.converted === false,
  );
  if (!candidates.length) return null;
  try {
    const target = await contactedStatus(active);
    const criteria = await leadEmailCriteria(active);
    let updated = 0;
    for (
      let offset = 0;
      offset < candidates.length && updated < 20;
      offset += 40
    ) {
      const chunk = candidates.slice(offset, offset + 40);
      const emailed = await emailedLeadIds(
        chunk.map((lead) => lead.salesforceId),
        criteria,
        active,
      );
      for (const lead of chunk) {
        if (!emailed.has(lead.salesforceId)) continue;
        await promote(lead, target, identity, active);
        if (++updated >= 20) break;
      }
    }
    return null;
  } catch (error) {
    if (
      error instanceof SalesforceError &&
      ['rate_limited', 'connection_changed', 'interrupted'].includes(error.code)
    )
      throw error;
    return error instanceof SalesforceError &&
      error.code === 'lead_status_permission_required'
      ? error.code
      : 'lead_status_update_failed';
  }
}
