import { randomUUID } from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { glyphContacts, glyphCrmRecords } from '@workspace/db';
import { withOwnerTransaction, type OwnerTransaction } from './owner-database';
import {
  LeadInputError,
  normalizeLead,
  type LeadInput,
} from './crm-lead-validation';
import {
  leadImportResult,
  parseLeadCsv,
  type LeadImportRow,
} from './crm-lead-csv';

async function insertLeads(
  database: OwnerTransaction,
  ownerId: string,
  leads: LeadInput[],
) {
  if (!leads.length) return [];
  const contacts = await database
    .insert(glyphContacts)
    .values(
      leads.map((lead) => ({
        id: randomUUID(),
        ownerId,
        email: lead.email,
        emailSuffix: lead.email.split('@')[1],
        firstName: lead.firstName,
        lastName: lead.lastName,
      })),
    )
    .onConflictDoNothing({
      target: [glyphContacts.ownerId, glyphContacts.email],
    })
    .returning({ id: glyphContacts.id, email: glyphContacts.email });
  const input = new Map(leads.map((lead) => [lead.email, lead]));
  if (contacts.length)
    await database
      .insert(glyphCrmRecords)
      .values(
        contacts.map((contact) => ({
          ownerId,
          contactEmail: contact.email,
          stage: input.get(contact.email)!.stage,
          closedOutcome: null,
          notes: input.get(contact.email)!.notes,
        })),
      )
      .onConflictDoNothing({
        target: [glyphCrmRecords.ownerId, glyphCrmRecords.contactEmail],
      });
  return contacts;
}

export async function createCrmLead(ownerId: string, input: unknown) {
  const lead = normalizeLead(input);
  return withOwnerTransaction(ownerId, async (database) => {
    const [contact] = await insertLeads(database, ownerId, [lead]);
    if (!contact)
      throw new LeadInputError(
        409,
        'This email is already in your Contacts. Find it in Leads or Opportunities; no existing details were changed.',
      );
    return { contactId: contact.id };
  });
}

function markDuplicates(rows: LeadImportRow[], emails: Set<string>) {
  for (const row of rows) {
    if (row.status !== 'ready') continue;
    if (emails.has(row.email)) {
      row.status = 'duplicate';
      row.error =
        'Email already exists in your Contacts or an earlier CSV row. Existing details are kept.';
    }
    emails.add(row.email);
  }
}

export async function importCrmLeads(
  ownerId: string,
  csv: string,
  commit: boolean,
) {
  const rows = parseLeadCsv(csv);
  return withOwnerTransaction(ownerId, async (database) => {
    // Serialize this owner's import previews/commits; uniqueness also protects
    // races with Gmail import and individual lead creation on other processes.
    await database.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`crm-intake:${ownerId}`}))`,
    );
    const emails = rows
      .filter((row) => row.status === 'ready')
      .map((row) => row.email);
    const existing = emails.length
      ? await database
          .select({ email: glyphContacts.email })
          .from(glyphContacts)
          .where(
            and(
              eq(glyphContacts.ownerId, ownerId),
              inArray(glyphContacts.email, emails),
            ),
          )
      : [];
    markDuplicates(rows, new Set(existing.map((row) => row.email)));
    if (!commit || rows.some((row) => row.status === 'invalid'))
      return leadImportResult(rows, false);
    const contacts = await insertLeads(
      database,
      ownerId,
      rows.filter((row) => row.status === 'ready'),
    );
    const created = new Set(contacts.map((contact) => contact.email));
    for (const row of rows) {
      if (row.status !== 'ready') continue;
      row.status = created.has(row.email) ? 'created' : 'duplicate';
      if (row.status === 'duplicate')
        row.error =
          'Email was added by another request. Existing details are kept.';
    }
    return leadImportResult(rows, true);
  });
}
