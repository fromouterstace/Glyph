import { and, eq, inArray, sql } from 'drizzle-orm';
import {
  glyphSequenceEnrollments as enrollments,
  glyphSequenceGroups as groups,
  glyphSequences as sequences,
} from '@workspace/db';
import { withOwnerTransaction } from './owner-database';
import { listCohortReports } from './sequence-cohort-reports';
import { groupSequenceIds } from './sequence-groups';
import { SequenceError } from './sequences';

export type SequenceGroupControlAction = 'start' | 'stop';

export async function controlSequenceGroup(
  ownerId: string,
  groupOrCohortId: string,
  action: SequenceGroupControlAction,
  expectedRevision?: number,
) {
  return withOwnerTransaction(ownerId, async (tx) => {
    // Serialize with membership edits before locking sending, so confirmation
    // applies to the exact owner-visible group revision the user reviewed.
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${ownerId + ':sequence-groups'}, 0))`,
    );
    // Serialize with worker claims so no new send can start halfway through
    // this all-member state change. Already-processing Gmail work is untouched.
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${ownerId + ':sequence-send'}, 0))`,
    );

    const [savedGroup] = await tx
      .select({ id: groups.id, revision: groups.revision })
      .from(groups)
      .where(and(eq(groups.ownerId, ownerId), eq(groups.id, groupOrCohortId)))
      .for('update');
    let ids: string[];
    if (savedGroup) {
      if (expectedRevision !== savedGroup.revision)
        throw new SequenceError(
          409,
          'This reporting group changed. Refresh it before starting or stopping.',
        );
      ids = await groupSequenceIds(tx, ownerId, groupOrCohortId);
    } else {
      const cohort = (await listCohortReports(tx, ownerId, groupOrCohortId))[0];
      if (!cohort)
        throw new SequenceError(404, 'Sequence group or cohort not found.');
      ids = cohort.sequenceIds;
    }
    if (!ids.length)
      return {
        action,
        updatedSequences: 0,
        updatedEnrollments: 0,
        skippedArchivedSequences: 0,
        skippedNeedsAttention: 0,
        leftProcessing: 0,
      };

    const sequenceRows = await tx
      .select({ id: sequences.id, status: sequences.status })
      .from(sequences)
      .where(and(eq(sequences.ownerId, ownerId), inArray(sequences.id, ids)))
      .orderBy(sequences.id)
      .for('update');
    if (sequenceRows.length !== ids.length)
      throw new SequenceError(
        409,
        'The sequence group or cohort changed while applying the action. Refresh and try again.',
      );

    const eligibleIds = sequenceRows
      .filter((sequence) => sequence.status !== 'archived')
      .map((sequence) => sequence.id);
    const skippedArchivedSequences = sequenceRows.length - eligibleIds.length;
    if (!eligibleIds.length)
      return {
        action,
        updatedSequences: 0,
        updatedEnrollments: 0,
        skippedArchivedSequences,
        skippedNeedsAttention: 0,
        leftProcessing: 0,
      };

    const activeRows = await tx
      .select({ sequenceId: enrollments.sequenceId })
      .from(enrollments)
      .where(
        and(
          eq(enrollments.ownerId, ownerId),
          inArray(enrollments.sequenceId, eligibleIds),
          eq(enrollments.status, 'active'),
        ),
      );
    const pausedRows = await tx
      .select({ sequenceId: enrollments.sequenceId })
      .from(enrollments)
      .where(
        and(
          eq(enrollments.ownerId, ownerId),
          inArray(enrollments.sequenceId, eligibleIds),
          eq(enrollments.status, 'paused'),
        ),
      );
    const processingRows = await tx
      .select({ sequenceId: enrollments.sequenceId })
      .from(enrollments)
      .where(
        and(
          eq(enrollments.ownerId, ownerId),
          inArray(enrollments.sequenceId, eligibleIds),
          eq(enrollments.status, 'processing'),
        ),
      );
    const attentionRows = await tx
      .select({ sequenceId: enrollments.sequenceId })
      .from(enrollments)
      .where(
        and(
          eq(enrollments.ownerId, ownerId),
          inArray(enrollments.sequenceId, eligibleIds),
          eq(enrollments.status, 'needs_attention'),
        ),
      );

    const sendableSequenceIds = new Set(
      [...activeRows, ...pausedRows, ...processingRows].map(
        (row) => row.sequenceId,
      ),
    );
    const actionableIds = eligibleIds.filter((sequenceId) =>
      sendableSequenceIds.has(sequenceId),
    );

    const nextStatus = action === 'start' ? 'active' : 'paused';
    const sequenceResult = actionableIds.length
      ? await tx
          .update(sequences)
          .set({ status: nextStatus })
          .where(
            and(
              eq(sequences.ownerId, ownerId),
              inArray(sequences.id, actionableIds),
              eq(sequences.status, action === 'start' ? 'paused' : 'active'),
            ),
          )
          .returning({ id: sequences.id })
      : [];

    const enrollmentResult = actionableIds.length
      ? await tx
          .update(enrollments)
          .set({ status: nextStatus })
          .where(
            and(
              eq(enrollments.ownerId, ownerId),
              inArray(enrollments.sequenceId, actionableIds),
              eq(enrollments.status, action === 'start' ? 'paused' : 'active'),
            ),
          )
          .returning({ id: enrollments.id })
      : [];

    return {
      action,
      updatedSequences: sequenceResult.length,
      updatedEnrollments: enrollmentResult.length,
      skippedArchivedSequences,
      skippedNeedsAttention: attentionRows.length,
      leftProcessing: processingRows.length,
    };
  });
}
