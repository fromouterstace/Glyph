import { and, eq, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { glyphSdrDrafts as drafts, glyphSequences } from '@workspace/db';
import { ApproveSdrDraftBody, EnrollSdrDraftBody } from '@workspace/api-zod';
import { withOwnerTransaction } from './owner-database';
import {
  assertDraftRevision,
  lockDraftForReview,
  publicSdrDraft,
  readSdrDraft,
} from './sdr-draft-store';
import { resolvedSdrRecipients, sdrApprovalToken } from './sdr-draft-preview';
import { SdrOutreachError, matchesPreviewToken } from './sdr-outreach-policy';
import {
  prepareSequenceEnrollment,
  enrollPreparedSequenceContacts,
} from './sequence-enrollment';

export async function approveSdrDraft(
  ownerId: string,
  id: string,
  body: unknown,
) {
  const input = ApproveSdrDraftBody.strict().safeParse(body);
  if (!input.success || !input.data.confirmed)
    throw new SdrOutreachError(
      400,
      'Confirm review of the exact copy, recipients and timing.',
    );
  return withOwnerTransaction(ownerId, async (tx) => {
    const row = await lockDraftForReview(tx, ownerId, id);
    assertDraftRevision(row, input.data.revision);
    if (!['draft', 'approved'].includes(row.status))
      throw new SdrOutreachError(409, 'This draft is not ready for approval.');
    const recipients = await resolvedSdrRecipients(tx, ownerId, row);
    const hash = sdrApprovalToken(row, recipients);
    if (!matchesPreviewToken(hash, input.data.previewToken))
      throw new SdrOutreachError(
        409,
        'Copy or recipient details changed. Preview again before approving.',
      );
    const sequenceId = row.sequenceId ?? randomUUID();
    if (row.sequenceId) {
      await tx
        .update(glyphSequences)
        .set({ steps: row.steps, status: 'paused' })
        .where(
          and(
            eq(glyphSequences.ownerId, ownerId),
            eq(glyphSequences.id, sequenceId),
          ),
        );
    } else {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtextextended(${ownerId + ':sequences'},0))`,
      );
      const [count] = await tx
        .select({ id: glyphSequences.id })
        .from(glyphSequences)
        .where(eq(glyphSequences.ownerId, ownerId))
        .limit(100)
        .offset(99);
      if (count)
        throw new SdrOutreachError(
          409,
          'This account has reached its 100-sequence limit.',
        );
      await tx.insert(glyphSequences).values({
        id: sequenceId,
        ownerId,
        name: `SDR · ${row.domain}`,
        steps: row.steps,
        status: 'paused',
      });
    }
    const [saved] = await tx
      .update(drafts)
      .set({
        status: 'approved',
        sequenceId,
        approvalHash: hash,
        approvedAt: new Date(),
        approvedRecipients: recipients.map(
          ({ contactId, email, stepsHash }) => ({
            contactId,
            email,
            stepsHash,
          }),
        ),
        updatedAt: new Date(),
      })
      .where(eq(drafts.id, id))
      .returning();
    return publicSdrDraft(saved);
  });
}

export async function enrollSdrDraft(
  ownerId: string,
  id: string,
  body: unknown,
  origin: string,
) {
  const input = EnrollSdrDraftBody.strict().safeParse(body);
  if (!input.success || !input.data.confirmed)
    throw new SdrOutreachError(
      400,
      'Explicitly confirm enrollment of the approved recipients.',
    );
  const row = await readSdrDraft(ownerId, id);
  assertDraftRevision(row, input.data.revision);
  if (!['approved', 'enrolled'].includes(row.status) || !row.sequenceId)
    throw new SdrOutreachError(
      409,
      'Approve the exact current revision before enrolling.',
    );
  if (row.status === 'enrolled')
    return { draft: row, enrolled: 0, skipped: row.recipientIds.length };
  const prepared = await prepareSequenceEnrollment(ownerId, origin);
  // Activation and approval are rechecked in the enrollment transaction as well.
  const result = await enrollPreparedSequenceContacts(
    ownerId,
    row.sequenceId,
    row.recipientIds,
    prepared,
    new Map(),
    { id, revision: input.data.revision },
  );
  return { draft: await readSdrDraft(ownerId, id), ...result };
}
