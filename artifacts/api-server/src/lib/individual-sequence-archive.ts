import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import {
  glyphIndividualBatches as batches,
  glyphIndividualDrafts as drafts,
  glyphIndividualNotifications as notifications,
} from '@workspace/db';
import { withOwnerTransaction } from './owner-database';
import { requireIndividualReviewer } from './individual-sequence-access';

// Retain copy and history. Never change approved drafts or their enrollments.
export async function archiveUnapprovedIndividualDrafts(ownerId: string) {
  await requireIndividualReviewer(ownerId);
  return withOwnerTransaction(ownerId, async (tx) => {
    // Match intake's lock order, so a retried/in-flight chunk cannot revive
    // archived copy. New batches created after this snapshot are not affected.
    const locked = await tx
      .select({ id: batches.id })
      .from(batches)
      .where(and(eq(batches.ownerId, ownerId), isNull(batches.archivedAt)))
      .orderBy(batches.id)
      .for('update');
    if (!locked.length) return { archivedCount: 0 };
    const now = new Date();
    const archived = await tx
      .update(drafts)
      .set({
        archivedAt: now,
        updatedAt: now,
        revision: sql`${drafts.revision} + 1`,
      })
      .where(
        and(
          eq(drafts.ownerId, ownerId),
          inArray(
            drafts.batchId,
            locked.map((row) => row.id),
          ),
          eq(drafts.status, 'pending_review'),
          isNull(drafts.archivedAt),
          isNull(drafts.sequenceId),
          isNull(drafts.enrollmentId),
        ),
      )
      .returning({ batchId: drafts.batchId });
    if (!archived.length) return { archivedCount: 0 };
    const ids = [...new Set(archived.map((row) => row.batchId))];
    await tx
      .update(batches)
      .set({ archivedAt: now })
      .where(and(eq(batches.ownerId, ownerId), inArray(batches.id, ids)));
    // Already-submitted alerts cannot be recalled; only stop unclaimed sends.
    await tx
      .update(notifications)
      .set({
        status: 'failed',
        lastError: 'Review alert suppressed: unapproved drafts were archived.',
        updatedAt: now,
      })
      .where(
        and(
          eq(notifications.ownerId, ownerId),
          inArray(notifications.batchId, ids),
          eq(notifications.status, 'pending'),
        ),
      );
    return { archivedCount: archived.length };
  });
}
