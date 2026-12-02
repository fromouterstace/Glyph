import { and, eq, inArray, isNull } from 'drizzle-orm';
import {
  glyphIndividualBatches as batches,
  glyphIndividualDrafts as drafts,
} from '@workspace/db';
import { withOwnerTransaction } from './owner-database';
import { requireIndividualReviewer } from './individual-sequence-access';
import {
  individualBulkSignatureInput,
  IndividualSequenceError,
} from './individual-sequence-policy';

export const INDIVIDUAL_SEQUENCE_SIGNATURE =
  '🚀,\nStacy Bradford\nFounding GTM at Frevana';

function appendSignature(body: string) {
  const normalized = body.replace(/\r\n?/g, '\n').trimEnd();
  if (
    normalized === INDIVIDUAL_SEQUENCE_SIGNATURE ||
    normalized.endsWith(`\n${INDIVIDUAL_SEQUENCE_SIGNATURE}`)
  )
    return body;
  const content = body.replace(/[ \t\r\n]+$/g, '');
  const next = content
    ? `${content}\n\n${INDIVIDUAL_SEQUENCE_SIGNATURE}`
    : INDIVIDUAL_SEQUENCE_SIGNATURE;
  if (next.length > 20_000)
    throw new IndividualSequenceError(
      409,
      'A pending email is too long to add the signature. No drafts were changed.',
    );
  return next;
}

export async function appendSignatureToIndividualDrafts(
  ownerId: string,
  value: unknown,
) {
  await requireIndividualReviewer(ownerId);
  individualBulkSignatureInput.parse(value);
  return withOwnerTransaction(ownerId, async (tx) => {
    const lockedBatches = await tx
      .select({ id: batches.id })
      .from(batches)
      .where(and(eq(batches.ownerId, ownerId), isNull(batches.archivedAt)))
      .orderBy(batches.id)
      .for('update');
    if (!lockedBatches.length)
      return { updatedDraftCount: 0, updatedEmailCount: 0 };

    const pending = await tx
      .select()
      .from(drafts)
      .where(
        and(
          eq(drafts.ownerId, ownerId),
          inArray(
            drafts.batchId,
            lockedBatches.map((batch) => batch.id),
          ),
          eq(drafts.status, 'pending_review'),
          isNull(drafts.archivedAt),
        ),
      )
      .orderBy(drafts.id)
      .for('update');
    let updatedDraftCount = 0;
    let updatedEmailCount = 0;
    const now = new Date();
    for (const draft of pending) {
      if (draft.sequenceId !== null || draft.enrollmentId !== null)
        throw new IndividualSequenceError(
          409,
          'A pending draft is already attached to an enrollment. No drafts were changed.',
        );
      const steps = draft.steps.map((step) => {
        if (!step || typeof step.body !== 'string')
          throw new IndividualSequenceError(
            409,
            'A pending email has invalid copy. No drafts were changed.',
          );
        const body = appendSignature(step.body);
        if (body !== step.body) updatedEmailCount += 1;
        return body === step.body ? step : { ...step, body };
      });
      if (steps.every((step, index) => step === draft.steps[index])) continue;
      const [updated] = await tx
        .update(drafts)
        .set({
          steps,
          revision: draft.revision + 1,
          updatedAt: now,
        })
        .where(
          and(
            eq(drafts.id, draft.id),
            eq(drafts.ownerId, ownerId),
            eq(drafts.revision, draft.revision),
            eq(drafts.status, 'pending_review'),
            isNull(drafts.archivedAt),
            isNull(drafts.sequenceId),
            isNull(drafts.enrollmentId),
          ),
        )
        .returning({ id: drafts.id });
      if (!updated)
        throw new IndividualSequenceError(
          409,
          'A pending draft changed while the signature was being saved. No drafts were changed.',
        );
      updatedDraftCount += 1;
    }
    return { updatedDraftCount, updatedEmailCount };
  });
}
