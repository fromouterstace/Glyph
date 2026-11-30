import { and, eq } from 'drizzle-orm';
import {
  glyphIndividualDrafts as drafts,
  glyphIndividualBatches as batches,
  type SequenceEnrollment,
} from '@workspace/db';
import { withOwnerTransaction } from './owner-database';
import { selectedSalesforceLeads } from './salesforce-leads';
import { individualLocationFields } from './individual-sequence-intake';
import { individualLeadTimeZone } from './individual-sequence-schedule';
import { IndividualSequenceError } from './individual-sequence-policy';

/** Recheck current Salesforce opt-out/conversion and exact recipient identity
 * before every individual message, not only when the reviewer approves.
 */
export async function verifyIndividualSendEligibility(
  enrollment: SequenceEnrollment,
) {
  const [individual] = await withOwnerTransaction(enrollment.ownerId, (tx) =>
    tx
      .select({ draft: drafts, organizationId: batches.organizationId })
      .from(drafts)
      .innerJoin(
        batches,
        and(
          eq(batches.id, drafts.batchId),
          eq(batches.ownerId, drafts.ownerId),
        ),
      )
      .where(
        and(
          eq(drafts.ownerId, enrollment.ownerId),
          eq(drafts.enrollmentId, enrollment.id),
        ),
      ),
  );
  if (!individual) return;
  const { draft, organizationId } = individual;
  if (draft.status !== 'approved' || draft.sequenceId !== enrollment.sequenceId)
    throw new IndividualSequenceError(
      409,
      'This individual sequence does not have a matching approved draft.',
    );
  const [lead] = await selectedSalesforceLeads(
    [draft.leadId],
    organizationId,
    await individualLocationFields(),
  );
  if (lead.email !== enrollment.contactEmail || lead.email !== draft.email)
    throw new IndividualSequenceError(
      409,
      'The Salesforce Lead email changed. No message was sent.',
    );
  const zone = individualLeadTimeZone({
    city: lead.salesforceFields?.city,
    state: lead.salesforceFields?.state,
    country: lead.salesforceFields?.country,
  });
  if (zone.timeZone !== draft.timeZone)
    throw new IndividualSequenceError(
      409,
      'The Salesforce Lead timezone changed. No message was sent.',
    );
}
