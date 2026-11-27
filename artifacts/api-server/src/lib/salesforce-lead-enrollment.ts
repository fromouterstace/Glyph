import { randomUUID } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import { glyphContacts } from '@workspace/db';
import type { SalesforceLeadEnrollment } from '@workspace/api-zod';
import { withOwnerTransaction } from './owner-database';
import {
  enrollPreparedSequenceContacts,
  prepareSequenceEnrollment,
} from './sequence-enrollment';
import { ownSequence, SequenceError } from './sequences';
import { resolveTrackingOrigin } from './tracking-origin';
import { selectedSalesforceLeads } from './salesforce-leads';
import { hasSalesforceAdminAccess } from './salesforce-access';
import { SalesforceError } from './salesforce-provider';

export async function enrollSelectedSalesforceLeads(
  ownerId: string,
  input: SalesforceLeadEnrollment,
  origin: string,
) {
  if (input.permissionConfirmed !== true)
    throw new SequenceError(
      400,
      'Confirm permission to contact and share these leads.',
    );
  // Fail before provider reads or local writes in the wrong environment.
  try {
    resolveTrackingOrigin(origin, '', 'web');
  } catch {
    throw new SequenceError(
      409,
      'Salesforce browsing works in Preview, but automatic enrollment requires published Glyph.',
    );
  }
  // Reject foreign or inactive sequences before accessing shared CRM records.
  await withOwnerTransaction(ownerId, async (tx) => {
    const sequence = await ownSequence(tx, ownerId, input.sequenceId);
    if (sequence.status !== 'active')
      throw new SequenceError(
        409,
        'Activate this sequence before enrolling leads.',
      );
  });
  const prepared = await prepareSequenceEnrollment(ownerId, origin);
  const leads = await selectedSalesforceLeads(
    input.leadIds,
    input.organizationId,
  );
  if (!(await hasSalesforceAdminAccess(ownerId)))
    throw new SalesforceError('administrator_access_changed');
  const unique = [...new Map(leads.map((lead) => [lead.email, lead])).values()];
  return withOwnerTransaction(ownerId, async (tx) => {
    await ownSequence(tx, ownerId, input.sequenceId);
    const created = await tx
      .insert(glyphContacts)
      .values(
        unique.map((lead) => ({
          id: randomUUID(),
          ownerId,
          firstName: lead.firstName,
          lastName: lead.lastName,
          email: lead.email,
          emailSuffix: lead.email.split('@')[1],
        })),
      )
      .onConflictDoNothing()
      .returning({ id: glyphContacts.id });
    const contacts = await tx
      .select({ id: glyphContacts.id })
      .from(glyphContacts)
      .where(
        and(
          eq(glyphContacts.ownerId, ownerId),
          inArray(
            glyphContacts.email,
            unique.map((lead) => lead.email),
          ),
        ),
      );
    // A nested savepoint shares the outer transaction. Sequence/capacity failure
    // rolls back imports too. All provider reads have already finished.
    const result = await enrollPreparedSequenceContacts(
      ownerId,
      input.sequenceId,
      contacts.map((contact) => contact.id),
      prepared,
    );
    return {
      imported: created.length,
      enrolled: result.enrolled,
      skipped: result.skipped + leads.length - unique.length,
    };
  });
}
