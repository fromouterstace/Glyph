import { z } from 'zod';
import { describedSalesforceObject, sfId } from './salesforce-field-metadata';
import { readSalesforceResource, SalesforceError } from './salesforce-provider';

const pageSchema = z.object({
  records: z.array(z.record(z.string(), z.unknown())).max(2000),
  done: z.boolean(),
  nextRecordsUrl: z.string().optional(),
});
const cursorPattern =
  /^\/services\/data\/v66\.0\/query\/[A-Za-z0-9]{15,18}-[0-9]+$/;
type Active = () => Promise<void>;
async function matchingIds(
  soql: string,
  field: string,
  ids: string[],
  active: Active,
  queryAll = false,
) {
  let path = `/services/data/v66.0/${queryAll ? 'queryAll' : 'query'}?q=${encodeURIComponent(soql)}`;
  const found = new Set<string>();
  const seen = new Set<string>();
  for (let page = 0; page < 100; page++) {
    await active();
    const result = pageSchema.parse(await readSalesforceResource(path));
    for (const row of result.records) {
      const id = z.string().regex(sfId).parse(row[field]);
      if (!ids.includes(id))
        throw new SalesforceError('invalid_email_activity');
      found.add(id);
    }
    if (result.done || found.size === ids.length) return found;
    const next = result.nextRecordsUrl;
    if (!next || !cursorPattern.test(next) || seen.has(next))
      throw new SalesforceError('email_history_incomplete');
    seen.add(next);
    path = next;
  }
  throw new SalesforceError('email_history_incomplete');
}
export async function leadEmailCriteria(active: Active) {
  await active();
  const task = await describedSalesforceObject('Task');
  const fields = new Set(task.fields.map((field) => field.name));
  if (!['WhoId', 'IsClosed', 'IsDeleted'].every((field) => fields.has(field)))
    throw new SalesforceError('email_history_unavailable');
  const types = [
    fields.has('TaskSubtype') ? "TaskSubtype = 'Email'" : null,
    fields.has('Type') ? "Type = 'Email'" : null,
    // Historical Glyph email logs predate subtype tagging. Never count pixel/click Tasks.
    fields.has('Subject')
      ? "Subject IN ('Glyph: Sent email confirmed', 'Glyph: Reply detected')"
      : null,
  ].filter(Boolean);
  if (!types.length) throw new SalesforceError('email_history_unavailable');
  const signals = fields.has('Subject')
    ? " AND (Subject = null OR Subject NOT IN ('Glyph: Pixel-load signal', 'Glyph: Tracked-link request'))"
    : '';
  return `(${types.join(' OR ')})${signals}`;
}
/** Match by Salesforce record references, never email address or subject fragments. */
export async function emailedLeadIds(
  ids: string[],
  criteria: string,
  active: Active,
) {
  if (
    !ids.length ||
    ids.length > 40 ||
    ids.some((id) => !sfId.test(id) || !id.startsWith('00Q'))
  )
    throw new SalesforceError('invalid_lead_update');
  const literals = ids.map((id) => `'${id}'`).join(',');
  const tasks = await matchingIds(
    `SELECT WhoId FROM Task WHERE WhoId IN (${literals}) AND IsClosed = true AND IsDeleted = false AND (${criteria})`,
    'WhoId',
    ids,
    active,
    true,
  );
  const remaining = ids.filter((id) => !tasks.has(id));
  if (!remaining.length) return tasks;
  await active();
  const relation = await describedSalesforceObject('EmailMessageRelation');
  if (!relation.fields.some((field) => field.name === 'RelationId'))
    throw new SalesforceError('email_history_unavailable');
  await active();
  const email = await describedSalesforceObject('EmailMessage');
  if (
    !['Status', 'Incoming', 'IsDeleted'].every((name) =>
      email.fields.some((field) => field.name === name),
    )
  )
    throw new SalesforceError('email_history_unavailable');
  const enhanced = await matchingIds(
    `SELECT RelationId FROM EmailMessageRelation WHERE RelationId IN (${remaining.map((id) => `'${id}'`).join(',')}) AND EmailMessage.IsDeleted = false AND (EmailMessage.Status = '3' OR (EmailMessage.Incoming = true AND EmailMessage.Status != '5'))`,
    'RelationId',
    remaining,
    active,
  );
  return new Set([...tasks, ...enhanced]);
}
