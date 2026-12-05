import { randomUUID } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import { glyphContacts } from '@workspace/db';
import type {
  SalesforceLeadEnrollment,
  SequenceStep,
  SalesforceLead,
} from '@workspace/api-zod';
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
import {
  salesforceFieldsByEmail,
  salesforceSequenceFields,
} from './salesforce-sequence-copy';
import {
  PersonalizationError,
  renderSequenceSteps,
  referencedSalesforceFields,
} from './sequence-personalization';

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
      'preview',
    );
  }
  // Reject foreign or inactive sequences before accessing shared CRM records.
  const initialSequence = await withOwnerTransaction(ownerId, async (tx) => {
    const sequence = await ownSequence(tx, ownerId, input.sequenceId);
    if (sequence.status !== 'active')
      throw new SequenceError(
        409,
        'Activate this sequence before enrolling leads.',
        'inactive',
      );
    return sequence;
  });
  const prepared = await prepareSequenceEnrollment(ownerId, origin);
  const leads = await selectedSalesforceLeads(
    input.leadIds,
    input.organizationId,
    referencedSalesforceFields(initialSequence.steps),
  );
  return enrollFetchedSalesforceRecipients(
    ownerId,
    input.sequenceId,
    initialSequence.steps,
    leads,
    prepared,
  );
}

/** Import and enroll atomically, after all authorized provider reads finish. */
export async function enrollFetchedSalesforceRecipients(
  ownerId: string,
  sequenceId: string,
  initialSteps: SequenceStep[],
  leads: (SalesforceLead & {
    salesforceFields?: Record<string, string | null>;
  })[],
  prepared: Awaited<ReturnType<typeof prepareSequenceEnrollment>>,
) {
  if (
    !leads.length ||
    leads.length > 2000 ||
    leads.some((lead) => lead.disabledReason)
  )
    throw new SequenceError(
      409,
      'Select 1–2,000 eligible Salesforce recipients.',
    );
  if (!(await hasSalesforceAdminAccess(ownerId)))
    throw new SalesforceError('administrator_access_changed');
  const unique = [...new Map(leads.map((lead) => [lead.email, lead])).values()];
  return withOwnerTransaction(ownerId, async (tx) => {
    const sequence = await ownSequence(tx, ownerId, sequenceId);
    if (JSON.stringify(sequence.steps) !== JSON.stringify(initialSteps))
      throw new SequenceError(
        409,
        'Sequence copy changed while Salesforce was read. Refresh and try again.',
        'changed_copy',
      );
    const fields = salesforceFieldsByEmail(leads, sequence.steps);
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
      sequenceId,
      contacts.map((contact) => contact.id),
      prepared,
      fields,
    );
    return {
      imported: created.length,
      enrolled: result.enrolled,
      skipped: result.skipped + leads.length - unique.length,
    };
  });
}

export async function previewSalesforceSequenceCopy(
  ownerId: string,
  sequenceId: string,
  organizationId: string,
  leadId: string,
) {
  const sequence = await withOwnerTransaction(ownerId, (tx) =>
    ownSequence(tx, ownerId, sequenceId),
  );
  const [lead] = await selectedSalesforceLeads(
    [leadId],
    organizationId,
    referencedSalesforceFields(sequence.steps),
  );
  if (!(await hasSalesforceAdminAccess(ownerId)))
    throw new SalesforceError('administrator_access_changed');
  try {
    return {
      recipientEmail: lead.email,
      steps: renderSequenceSteps(
        sequence.steps,
        salesforceSequenceFields(lead),
      ),
    };
  } catch (error) {
    if (error instanceof PersonalizationError)
      throw new SequenceError(409, error.message);
    throw error;
  }
}
