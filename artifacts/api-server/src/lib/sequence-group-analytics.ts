import { and, count, eq, inArray, isNull } from 'drizzle-orm';
import {
  glyphSequenceEnrollments as enrollments,
  glyphSequenceAttempts as attempts,
  glyphMessages as messages,
  glyphEvents as events,
} from '@workspace/db';
import { withOwnerTransaction, type OwnerTransaction } from './owner-database';
import {
  ownSequenceGroup,
  groupSequenceIds,
  publicGroup,
} from './sequence-groups';
import { collectSignals, emptyVariant, recordSent } from './sequence-analytics';
import { listCohortReports } from './sequence-cohort-reports';
import { SequenceError } from './sequences';

async function reportingGroup(
  tx: OwnerTransaction,
  ownerId: string,
  id: string,
) {
  try {
    const group = await ownSequenceGroup(tx, ownerId, id);
    return publicGroup(group, await groupSequenceIds(tx, ownerId, id));
  } catch (error) {
    if (!(error instanceof SequenceError) || error.status !== 404) throw error;
    const [cohort] = await listCohortReports(tx, ownerId, id);
    if (!cohort) throw error;
    return cohort;
  }
}

async function groupAttempts(
  tx: OwnerTransaction,
  ownerId: string,
  ids: string[],
) {
  if (!ids.length) return [];
  return tx
    .select({
      enrollmentId: attempts.enrollmentId,
      step: attempts.step,
      messageId: attempts.messageId,
    })
    .from(attempts)
    .innerJoin(
      messages,
      and(
        eq(messages.id, attempts.messageId),
        eq(messages.ownerId, ownerId),
        isNull(messages.archivedAt),
        eq(messages.status, 'sent'),
      ),
    )
    .where(
      and(eq(attempts.ownerId, ownerId), inArray(attempts.enrollmentId, ids)),
    );
}

async function groupSignals(
  tx: OwnerTransaction,
  ownerId: string,
  ids: string[],
) {
  if (!ids.length) return collectSignals([]);
  const rows = await tx
    .select({
      messageId: events.messageId,
      type: events.type,
      automated: events.automated,
      total: count(),
    })
    .from(events)
    .innerJoin(
      messages,
      and(
        eq(messages.id, events.messageId),
        eq(messages.ownerId, ownerId),
        isNull(messages.archivedAt),
      ),
    )
    .where(
      and(
        inArray(events.messageId, ids),
        inArray(events.type, ['open', 'click', 'reply']),
      ),
    )
    .groupBy(events.messageId, events.type, events.automated);
  return collectSignals(rows);
}

export async function sequenceGroupDetail(ownerId: string, id: string) {
  return withOwnerTransaction(ownerId, async (tx) => {
    const group = await reportingGroup(tx, ownerId, id);
    const ids = group.sequenceIds;
    const rows = ids.length
      ? await tx
          .select()
          .from(enrollments)
          .where(
            and(
              eq(enrollments.ownerId, ownerId),
              inArray(enrollments.sequenceId, ids),
            ),
          )
          .orderBy(enrollments.contactEmail, enrollments.id)
      : [];
    const leads = rows.map((row) => ({
      id: row.id,
      sequenceId: row.sequenceId,
      contactEmail: row.contactEmail,
      contactName: row.contactName,
      status: row.status,
      nextStep: row.nextStep,
      stepCount: row.steps.length,
      nextAt: row.nextAt.toISOString(),
      total: { ...emptyVariant(), assigned: 1 },
    }));
    const byLead = new Map(leads.map((lead) => [lead.id, lead]));
    const total = { ...emptyVariant(), assigned: rows.length };
    const statusCounts: Record<string, number> = {};
    const steps = new Map<number, ReturnType<typeof emptyVariant>>();
    for (const row of rows) {
      statusCounts[row.status] = (statusCounts[row.status] ?? 0) + 1;
      row.steps.forEach((_step, index) => {
        const metrics = steps.get(index) ?? emptyVariant();
        metrics.assigned++;
        steps.set(index, metrics);
      });
    }
    const sent = await groupAttempts(
      tx,
      ownerId,
      rows.map((row) => row.id),
    );
    const signals = await groupSignals(tx, ownerId, [
      ...new Set(sent.map((row) => row.messageId)),
    ]);
    const counted = new Set<string>();
    for (const attempt of sent) {
      if (counted.has(attempt.messageId)) continue;
      counted.add(attempt.messageId);
      const signal = signals.get(attempt.messageId);
      recordSent(total, signal);
      const lead = byLead.get(attempt.enrollmentId);
      if (lead) recordSent(lead.total, signal);
      const step = steps.get(attempt.step);
      if (step) recordSent(step, signal);
    }
    return {
      group,
      total,
      statusCounts,
      leads,
      steps: [...steps]
        .sort(([a], [b]) => a - b)
        .map(([index, metrics]) => ({ step: index + 1, metrics })),
    };
  });
}
