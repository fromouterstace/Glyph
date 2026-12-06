import type { z } from 'zod';
import {
  ReviewSalesforceCsvRepairBody,
  ReviewSalesforceCsvRepairResponse,
} from '@workspace/api-zod';
import { withSalesforceRead } from './salesforce-field-metadata';
import { SalesforceError, salesforceRequest } from './salesforce-provider';
import { presentLead } from './salesforce-leads';

type Input = z.infer<typeof ReviewSalesforceCsvRepairBody>;
type Finding = z.infer<
  typeof ReviewSalesforceCsvRepairResponse
>['findings'][number];
type Lead = ReturnType<typeof presentLead>;
const validId = (value: string) =>
  /^00Q[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?$/.test(value);
const validEmail = (value: string) =>
  /^[^\s@'"\\\p{Cc}]+@[^\s@'"\\\p{Cc}]+\.[^\s@'"\\\p{Cc}]+$/u.test(value);
const literal = (value: string) =>
  `'${value.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`;
const emailKey = (value: string) => value.trim().toLowerCase();

async function readCandidateBatch(rows: Input['rows']) {
  const ids = [
    ...new Set(rows.map((row) => row.leadId.trim()).filter(validId)),
  ];
  const emails = [
    ...new Set(rows.map((row) => emailKey(row.email)).filter(validEmail)),
  ];
  const conditions: string[] = [];
  if (ids.length) conditions.push(`Id IN (${ids.map(literal).join(',')})`);
  if (emails.length)
    conditions.push(`Email IN (${emails.map(literal).join(',')})`);
  if (!conditions.length) return [];
  const query = `SELECT Id, FirstName, LastName, Email, Company, IsConverted, HasOptedOutOfEmail FROM Lead WHERE (${conditions.join(' OR ')}) LIMIT 201`;
  const result = await salesforceRequest(
    `/services/data/v66.0/query?q=${encodeURIComponent(query)}`,
  );
  if (!result.records || result.done !== true || result.records.length > 200)
    throw new SalesforceError('incomplete_lead_results');
  return result.records.map(presentLead);
}

function finding(
  row: number,
  status: Finding['status'],
  message: string,
  proposedLeadId: string | null = null,
): Finding {
  return { row, status, message, proposedLeadId };
}

function evaluateRow(row: Input['rows'][number], leads: Lead[]): Finding {
  const id = row.leadId.trim();
  const email = emailKey(row.email);
  const byId = validId(id)
    ? leads.find((lead) => lead.id.slice(0, 15) === id.slice(0, 15))
    : undefined;
  if (byId) {
    if (email && email !== byId.email)
      return finding(
        row.row,
        'conflict',
        'The CSV email does not match this Salesforce Lead ID. Review the identity; no automatic replacement is allowed.',
      );
    return byId.disabledReason
      ? finding(row.row, 'ineligible', byId.disabledReason)
      : finding(
          row.row,
          'verified',
          'The current Salesforce Lead ID is eligible. No change is proposed.',
        );
  }
  if (validId(id))
    return finding(
      row.row,
      'unresolved',
      'This Lead ID was not found. Review it manually; an existing valid-looking ID is never replaced automatically.',
    );
  if (!validEmail(email))
    return finding(
      row.row,
      'unresolved',
      'A missing or invalid Lead ID needs a usable exact email match. Add an email or identify the Lead manually.',
    );
  const matches = leads.filter((lead) => lead.email === email);
  if (matches.length > 1)
    return finding(
      row.row,
      'ambiguous',
      'More than one Salesforce Lead has this exact email. Choose the correct Lead manually.',
    );
  if (!matches.length)
    return finding(
      row.row,
      'unresolved',
      'No Salesforce Lead matches this exact email. Nothing was created or changed.',
    );
  const lead = matches[0];
  return lead.disabledReason
    ? finding(row.row, 'ineligible', lead.disabledReason)
    : finding(
        row.row,
        'proposed',
        'One eligible Salesforce Lead has this exact email. Review this proposed Lead ID before applying it to the CSV.',
        lead.id,
      );
}

export async function lookupCsvRepairs(input: Input) {
  if (new Set(input.rows.map((row) => row.row)).size !== input.rows.length)
    throw new SalesforceError('invalid_selection');
  return withSalesforceRead(async (organizationId) => {
    if (organizationId.slice(0, 15) !== input.organizationId.slice(0, 15))
      throw new SalesforceError('organization_changed');
    const leads = new Map<string, Lead>();
    for (let offset = 0; offset < input.rows.length; offset += 50)
      for (const lead of await readCandidateBatch(
        input.rows.slice(offset, offset + 50),
      ))
        leads.set(lead.id.slice(0, 15), lead);
    return {
      organizationId,
      findings: input.rows.map((row) => evaluateRow(row, [...leads.values()])),
    };
  });
}
