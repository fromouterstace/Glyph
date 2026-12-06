import { ReplitConnectors } from '@replit/connectors-sdk';
import { withinDeadline } from './alert-policy';
import { z } from 'zod';
import { SalesforceError } from './salesforce-error';
import {
  beginSalesforceRequest,
  finishSalesforceProbe,
  holdSalesforceQuota,
} from './salesforce-quota';

export { SalesforceError } from './salesforce-error';

const connectors = new ReplitConnectors();
const base = '/services/data/v66.0';
const providerResult = z.object({
  organization_id: z.string().optional(),
  user_id: z.string().optional(),
  createable: z.boolean().optional(),
  updateable: z.boolean().optional(),
  fields: z
    .array(
      z.object({
        name: z.string(),
        createable: z.boolean(),
        updateable: z.boolean().optional(),
        type: z.string().optional(),
        picklistValues: z
          .array(z.object({ value: z.string(), active: z.boolean() }))
          .optional(),
      }),
    )
    .optional(),
  records: z.array(z.record(z.string(), z.unknown())).optional(),
  done: z.boolean().optional(),
  nextRecordsUrl: z.string().optional(),
  success: z.boolean().optional(),
  id: z.string().optional(),
});
export type SalesforceIdentity = { organizationId: string; userId: string };
export type SalesforceTarget = {
  whoId: string;
  whatId: string | null;
  taskId?: string;
};
async function salesforceResource(
  path: string,
  body?: Record<string, unknown>,
) {
  const response = await salesforceFetch(path, {
    method: body ? 'POST' : 'GET',
    ...(body
      ? {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      : {}),
  });
  return withinDeadline(response.json(), 5000);
}
async function salesforceFetch(
  path: string,
  options: NonNullable<Parameters<ReplitConnectors['proxy']>[2]>,
  leadUpdate = false,
) {
  const probe = await beginSalesforceRequest(path.startsWith(base));
  let succeeded = false;
  try {
    const response = await withinDeadline(
      connectors.proxy('salesforce', path, options),
      10_000,
    );
    if (leadUpdate && response.status === 412)
      throw new SalesforceError('lead_changed');
    await checkSalesforceResponse(response);
    succeeded = true;
    return response;
  } finally {
    await finishSalesforceProbe(probe, succeeded);
  }
}
async function checkSalesforceResponse(response: Response) {
  const quota =
    response.status === 403 && (await isDailyQuotaResponse(response));
  if (response.status === 429 || quota) {
    throw new SalesforceError(
      'rate_limited',
      await holdSalesforceQuota(quota, response.headers.get('retry-after')),
    );
  }
  // A timeout, malformed response or 5xx may conceal an accepted Task.
  if (response.status >= 500) throw new Error('Salesforce outcome unknown');
  if (!response.ok)
    throw new SalesforceError(
      response.status === 401 || response.status === 403
        ? 'access_denied'
        : 'request_rejected',
    );
}
async function isDailyQuotaResponse(response: Response) {
  const body: unknown = await withinDeadline(
    response
      .clone()
      .json()
      .catch(() => null),
    5000,
  );
  const errors = Array.isArray(body) ? body : [body];
  return errors.some(
    (error: unknown) =>
      error !== null &&
      typeof error === 'object' &&
      'errorCode' in error &&
      error.errorCode === 'REQUEST_LIMIT_EXCEEDED',
  );
}
/** Only Status is written, and only if Salesforce still has the inspected version. */
export async function updateSalesforceLeadStatus(
  id: string,
  status: string,
  modifiedAt: string,
) {
  if (
    !validId(id) ||
    !id.startsWith('00Q') ||
    !status.trim() ||
    status.length > 255
  )
    throw new SalesforceError('invalid_lead_update');
  const modified = new Date(modifiedAt);
  if (!Number.isFinite(modified.getTime()))
    throw new SalesforceError('invalid_lead_version');
  const response = await salesforceFetch(
    `${base}/sobjects/Lead/${id}`,
    {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'If-Unmodified-Since': modified.toUTCString(),
      },
      body: JSON.stringify({ Status: status }),
    },
    true,
  );
  if (response.status !== 204)
    throw new Error('Salesforce update outcome unknown');
}
export async function salesforceRequest(
  path: string,
  body?: Record<string, unknown>,
) {
  return providerResult.parse(await salesforceResource(path, body));
}
/** Write only through the explicitly approved Salesforce REST action path. */
export async function salesforceAction(
  path: string,
  body: Record<string, unknown>,
) {
  if (!/^\/services\/data\/v66\.0\/actions\/standard\/convertLead$/.test(path))
    throw new SalesforceError('unsupported_salesforce_action');
  return salesforceResource(path, body);
}
/** Read-only metadata access; callers must validate metadata and pin identity. */
export async function readSalesforceResource(path: string): Promise<unknown> {
  return salesforceResource(path);
}
export async function salesforceIdentity(): Promise<SalesforceIdentity> {
  const data = await salesforceRequest('/services/oauth2/userinfo');
  if (!validId(data.organization_id) || !validId(data.user_id))
    throw new SalesforceError('identity_unavailable');
  return { organizationId: data.organization_id, userId: data.user_id };
}
export async function verifySalesforceAccess() {
  const identity = await salesforceIdentity();
  const task = await salesforceRequest(`${base}/sobjects/Task/describe`);
  const required = ['WhoId', 'WhatId', 'Subject', 'Description', 'Status'];
  if (
    !task.createable ||
    !required.every((name) =>
      task.fields?.some(
        (f: { name: string; createable: boolean }) =>
          f.name === name && f.createable,
      ),
    ) ||
    !task.fields?.some(
      (f: {
        name: string;
        picklistValues?: Array<{ value: string; active: boolean }>;
      }) =>
        f.name === 'Status' &&
        f.picklistValues?.some((p) => p.active && p.value === 'Completed'),
    )
  )
    throw new SalesforceError('task_permission_required');
  return identity;
}

export async function verifySalesforceCalendarClickAccess() {
  const identity = await salesforceIdentity();
  const lead = await salesforceRequest(`${base}/sobjects/Lead/describe`);
  const field = lead.fields?.find(
    (candidate) => candidate.name === 'Calendar_to_LinkedIn_Task__c',
  );
  if (!lead.updateable || field?.type !== 'boolean' || !field.updateable)
    throw new SalesforceError('calendar_click_field_unavailable');
  return identity;
}

export async function findSalesforceCalendarClickLead(email: string) {
  if (
    !/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(email) ||
    email.length > 254
  )
    throw new SalesforceError('recipient_not_single_address');
  const literal = email.replaceAll('\\', '\\\\').replaceAll("'", "\\'");
  const records = await query(
    `SELECT Id, Calendar_to_LinkedIn_Task__c FROM Lead WHERE Email = '${literal}' AND IsConverted = false LIMIT 2`,
  );
  if (records.length > 1) return { kind: 'ambiguous' as const };
  const lead = records[0];
  if (!lead) return { kind: 'unmatched' as const };
  if (
    !validId(lead.Id) ||
    !lead.Id.startsWith('00Q') ||
    typeof lead.Calendar_to_LinkedIn_Task__c !== 'boolean'
  )
    throw new SalesforceError('invalid_lead_record');
  return {
    kind: 'matched' as const,
    id: lead.Id,
    checked: lead.Calendar_to_LinkedIn_Task__c,
  };
}

export async function readSalesforceCalendarClickFlag(id: string) {
  if (!validId(id) || !id.startsWith('00Q'))
    throw new SalesforceError('invalid_lead_record');
  const response = await salesforceFetch(
    `${base}/sobjects/Lead/${id}?fields=Id,Calendar_to_LinkedIn_Task__c`,
    { method: 'GET' },
  );
  const record: unknown = await withinDeadline(response.json(), 5000);
  if (
    !record ||
    typeof record !== 'object' ||
    !('Calendar_to_LinkedIn_Task__c' in record) ||
    typeof record.Calendar_to_LinkedIn_Task__c !== 'boolean'
  )
    throw new SalesforceError('invalid_lead_record');
  return record.Calendar_to_LinkedIn_Task__c;
}

export async function setSalesforceCalendarClickFlag(id: string) {
  if (!validId(id) || !id.startsWith('00Q'))
    throw new SalesforceError('invalid_lead_record');
  const response = await salesforceFetch(
    `${base}/sobjects/Lead/${id}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ Calendar_to_LinkedIn_Task__c: true }),
    },
    true,
  );
  if (response.status !== 204)
    throw new Error('Salesforce Lead update outcome unknown');
}
function validId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[a-zA-Z0-9]{15}(?:[a-zA-Z0-9]{3})?$/.test(value)
  );
}
async function query(soql: string) {
  let path = `${base}/query?q=${encodeURIComponent(soql)}`;
  const records: Array<Record<string, unknown>> = [];
  for (let page = 0; page < 20; page++) {
    const data = await salesforceRequest(path);
    if (!Array.isArray(data.records))
      throw new SalesforceError('invalid_query_result');
    records.push(...data.records);
    if (data.done === true) return records;
    if (
      typeof data.nextRecordsUrl !== 'string' ||
      !/^\/services\/data\/v66\.0\/query\/[a-zA-Z0-9-]+$/.test(
        data.nextRecordsUrl,
      )
    )
      throw new SalesforceError('invalid_pagination');
    path = data.nextRecordsUrl;
  }
  // Never deliver to a partial set of opportunities.
  throw new SalesforceError('too_many_matches');
}
export async function findSalesforceTargets(
  email: string,
): Promise<SalesforceTarget[]> {
  if (
    !/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(email) ||
    email.length > 254
  )
    throw new SalesforceError('recipient_not_single_address');
  const literal = email.replaceAll('\\', '\\\\').replaceAll("'", "\\'");
  const contacts = await query(
    `SELECT Id FROM Contact WHERE Email = '${literal}' LIMIT 2`,
  );
  const leads = await query(
    `SELECT Id FROM Lead WHERE Email = '${literal}' AND IsConverted = false LIMIT 2`,
  );
  if (contacts.length + leads.length > 1)
    throw new SalesforceError('ambiguous_recipient');
  const match = contacts[0] ?? leads[0];
  if (!match) return [];
  if (!validId(match.Id)) throw new SalesforceError('invalid_record_id');
  const whoId = match.Id;
  if (!contacts.length) return [{ whoId, whatId: null }];
  const roles = await query(
    `SELECT OpportunityId FROM OpportunityContactRole WHERE ContactId = '${match.Id}'`,
  );
  const direct = await query(
    `SELECT Id FROM Opportunity WHERE ContactId = '${match.Id}'`,
  );
  const ids = [
    ...new Set([
      ...roles.map((r) => r.OpportunityId),
      ...direct.map((r) => r.Id),
    ]),
  ];
  if (!ids.every(validId)) throw new SalesforceError('invalid_record_id');
  return ids.length
    ? ids.map((whatId) => ({ whoId, whatId }))
    : [{ whoId, whatId: null }];
}
export async function createSalesforceActivity(body: Record<string, unknown>) {
  const result = await salesforceRequest(`${base}/sobjects/Task`, body);
  if (result.success !== true || !validId(result.id))
    throw new Error('Salesforce Task confirmation missing');
  return result.id as string;
}
