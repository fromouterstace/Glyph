import { and, eq, inArray, isNull } from 'drizzle-orm';
import {
  glyphIndividualBatches as batches,
  glyphIndividualDrafts as drafts,
} from '@workspace/db';
import { withOwnerTransaction } from './owner-database';
import { requireIndividualReviewer } from './individual-sequence-access';
import {
  individualBulkScheduleInput,
  IndividualSequenceError,
} from './individual-sequence-policy';
import { resolveIndividualSchedules } from './individual-sequence-schedule';
import { renderSequenceSteps } from './sequence-personalization';

export async function bulkScheduleIndividualDrafts(
  ownerId: string,
  value: unknown,
) {
  await requireIndividualReviewer(ownerId);
  const input = individualBulkScheduleInput.parse(value);
  return withOwnerTransaction(ownerId, async (tx) => {
    const lockedBatches = await tx
      .select({ id: batches.id })
      .from(batches)
      .where(and(eq(batches.ownerId, ownerId), isNull(batches.archivedAt)))
      .orderBy(batches.id)
      .for('update');
    if (!lockedBatches.length) return { updatedCount: 0 };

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
    if (!pending.length) return { updatedCount: 0 };
    if (
      pending.some(
        (draft) =>
          draft.steps.length !== input.steps.length ||
          draft.sequenceId !== null ||
          draft.enrollmentId !== null,
      )
    )
      throw new IndividualSequenceError(
        409,
        'All pending drafts must have exactly three editable steps. No drafts were changed.',
      );

    const now = new Date();
    for (const draft of pending) {
      const steps = draft.steps.map((step, index) => ({
        ...step,
        ...input.steps[index],
      }));
      try {
        resolveIndividualSchedules(steps, draft.timeZone);
      } catch (error) {
        throw new IndividualSequenceError(
          409,
          error instanceof Error
            ? error.message
            : 'Choose valid future dates and times for every lead.',
        );
      }
      renderSequenceSteps(
        steps.map((step) => ({ ...step, delayHours: 0 })),
        {
          firstName: '',
          lastName: '',
          fullName: '',
          company: '',
          email: '',
        },
        { requireResolved: true },
      );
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
          'A pending draft changed while the bulk schedule was being saved. No drafts were changed.',
        );
    }
    return { updatedCount: pending.length };
  });
}
