import { randomUUID } from 'node:crypto';
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import {
  glyphSequenceGroups as groups,
  glyphSequenceGroupMembers as members,
  glyphIndividualDrafts as drafts,
  glyphSequences as sequences,
} from '@workspace/db';
import type {
  SequenceGroupInput,
  SequenceGroupUpdate,
} from '@workspace/api-zod';
import { withOwnerTransaction, type OwnerTransaction } from './owner-database';
import { SequenceError } from './sequences';
import { listCohortReports } from './sequence-cohort-reports';

export async function ownSequenceGroup(
  tx: OwnerTransaction,
  ownerId: string,
  id: string,
) {
  const [group] = await tx
    .select()
    .from(groups)
    .where(and(eq(groups.ownerId, ownerId), eq(groups.id, id)))
    .for('update');
  if (!group) throw new SequenceError(404, 'Tracking group not found.');
  return group;
}

export async function groupSequenceIds(
  tx: OwnerTransaction,
  ownerId: string,
  groupId: string,
) {
  const rows = await tx
    .select({ id: members.sequenceId })
    .from(members)
    .where(
      and(
        eq(members.ownerId, ownerId),
        eq(members.groupId, groupId),
        isNull(members.removedAt),
      ),
    )
    .orderBy(members.sequenceId);
  return rows.map((row) => row.id);
}

export function publicGroup(
  group: typeof groups.$inferSelect,
  sequenceIds: string[],
) {
  return {
    id: group.id,
    name: group.name,
    reportType: 'group' as const,
    revision: group.revision,
    sequenceIds,
    createdAt: group.createdAt.toISOString(),
    updatedAt: group.updatedAt.toISOString(),
  };
}

export async function listSequenceGroups(ownerId: string) {
  return withOwnerTransaction(ownerId, async (tx) => {
    const rows = await tx
      .select()
      .from(groups)
      .where(eq(groups.ownerId, ownerId))
      .orderBy(desc(groups.createdAt));
    const associations = await tx
      .select()
      .from(members)
      .where(and(eq(members.ownerId, ownerId), isNull(members.removedAt)))
      .orderBy(members.sequenceId);
    return {
      groups: [
        ...rows.map((row) =>
          publicGroup(
            row,
            associations
              .filter((member) => member.groupId === row.id)
              .map((member) => member.sequenceId),
          ),
        ),
        ...(await listCohortReports(tx, ownerId)),
      ].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    };
  });
}

export async function listSequenceGroupCandidates(ownerId: string) {
  return withOwnerTransaction(ownerId, async (tx) => {
    const rows = await tx
      .select({
        id: sequences.id,
        company: drafts.company,
        contactEmail: drafts.email,
        firstName: drafts.firstName,
        lastName: drafts.lastName,
        status: sequences.status,
        steps: drafts.steps,
        groupId: members.groupId,
      })
      .from(sequences)
      .innerJoin(
        drafts,
        and(
          eq(drafts.sequenceId, sequences.id),
          eq(drafts.ownerId, ownerId),
          eq(drafts.status, 'approved'),
          isNull(drafts.archivedAt),
        ),
      )
      .leftJoin(
        members,
        and(
          eq(members.sequenceId, sequences.id),
          eq(members.ownerId, ownerId),
          isNull(members.removedAt),
        ),
      )
      .where(eq(sequences.ownerId, ownerId))
      .orderBy(desc(sequences.createdAt), sequences.id);
    return {
      sequences: rows.map(({ steps, firstName, lastName, ...row }) => ({
        ...row,
        contactName: [firstName, lastName].filter(Boolean).join(' '),
        stepCount: steps.length,
      })),
    };
  });
}

async function validateMembers(
  tx: OwnerTransaction,
  ownerId: string,
  ids: string[],
  groupId: string,
) {
  if (ids.length < 2 || ids.length > 1000 || new Set(ids).size !== ids.length)
    throw new SequenceError(
      400,
      'Select 2–1000 different individual sequences.',
    );
  const eligible = await tx
    .select({ id: sequences.id })
    .from(sequences)
    .innerJoin(
      drafts,
      and(
        eq(drafts.sequenceId, sequences.id),
        eq(drafts.ownerId, ownerId),
        eq(drafts.status, 'approved'),
        isNull(drafts.archivedAt),
      ),
    )
    .where(and(eq(sequences.ownerId, ownerId), inArray(sequences.id, ids)));
  if (eligible.length !== ids.length)
    throw new SequenceError(
      409,
      'Select only your approved individual sequences. Refresh the selection.',
    );
  const occupied = await tx
    .select({ groupId: members.groupId })
    .from(members)
    .where(
      and(
        eq(members.ownerId, ownerId),
        inArray(members.sequenceId, ids),
        isNull(members.removedAt),
      ),
    );
  if (occupied.some((row) => row.groupId !== groupId))
    throw new SequenceError(
      409,
      'A selected sequence already belongs to another tracking group. Refresh the selection.',
    );
}

async function replaceMembers(
  tx: OwnerTransaction,
  ownerId: string,
  groupId: string,
  ids: string[],
) {
  await validateMembers(tx, ownerId, ids, groupId);
  // Retain past membership; reporting changes never touch sequences or enrollments.
  await tx
    .update(members)
    .set({ removedAt: new Date() })
    .where(
      and(
        eq(members.ownerId, ownerId),
        eq(members.groupId, groupId),
        isNull(members.removedAt),
      ),
    );
  await tx
    .insert(members)
    .values(ids.map((sequenceId) => ({ ownerId, groupId, sequenceId })))
    .onConflictDoUpdate({
      target: [members.ownerId, members.groupId, members.sequenceId],
      set: { removedAt: null },
    });
}

export async function saveSequenceGroup(
  ownerId: string,
  input: SequenceGroupInput | SequenceGroupUpdate,
  id?: string,
) {
  const name = input.name?.trim();
  if (input.name !== undefined && !name)
    throw new SequenceError(400, 'Name the tracking group.');
  return withOwnerTransaction(ownerId, async (tx) => {
    // All membership writers use the same owner lock, preventing overlapping
    // groups even when two browser tabs submit different group IDs at once.
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${ownerId + ':sequence-groups'}, 0))`,
    );
    const current = id ? await ownSequenceGroup(tx, ownerId, id) : null;
    if (
      current &&
      (!('revision' in input) || current.revision !== input.revision)
    )
      throw new SequenceError(
        409,
        'This group changed. Refresh it before saving again; your edits have not been applied.',
      );
    const groupId = current?.id ?? randomUUID();
    let saved;
    if (current) {
      [saved] = await tx
        .update(groups)
        .set({
          name: name ?? current.name,
          revision: current.revision + 1,
          updatedAt: new Date(),
        })
        .where(and(eq(groups.id, groupId), eq(groups.ownerId, ownerId)))
        .returning();
    } else {
      if (!name || !input.sequenceIds)
        throw new SequenceError(
          400,
          'Name the group and select individual sequences.',
        );
      [saved] = await tx
        .insert(groups)
        .values({ id: groupId, ownerId, name })
        .returning();
    }
    if (input.sequenceIds)
      await replaceMembers(tx, ownerId, groupId, input.sequenceIds);
    return publicGroup(saved, await groupSequenceIds(tx, ownerId, groupId));
  });
}
