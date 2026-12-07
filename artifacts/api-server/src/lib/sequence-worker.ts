import { and, asc, count, eq, gte, lt, lte, sql } from 'drizzle-orm';
import {
  db,
  glyphSequenceEnrollments,
  glyphSequenceAttempts,
  glyphSequences,
} from '@workspace/db';
import { withOwnerTransaction } from './owner-database';
import { ownSequence } from './sequences';
import {
  dispatchSequenceEnrollment,
  finishEnrollment,
  type SequenceDispatchPhase,
} from './sequence-dispatch';
import {
  MAX_SEQUENCE_SENDS_PER_ROLLING_DAY,
  sequenceSendPacingDelay,
} from './sequence-send-pacing';
import { logger, logSafeError } from './logger';
import {
  createSequenceWorkerObserver,
  type SequenceWorkerBatchSummary,
} from './sequence-worker-observability';

/** Database-only claim: network I/O must never hold an owner transaction open. */
export async function claimSequenceEnrollment(
  ownerId: string,
  id: string,
  now = Date.now(),
) {
  return withOwnerTransaction(ownerId, async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${ownerId + ':sequence-send'}, 0))`,
    );
    const [candidate] = await tx
      .select()
      .from(glyphSequenceEnrollments)
      .where(
        and(
          eq(glyphSequenceEnrollments.id, id),
          eq(glyphSequenceEnrollments.ownerId, ownerId),
        ),
      );
    if (
      !candidate ||
      candidate.status !== 'active' ||
      candidate.nextAt.getTime() > now
    )
      return undefined;
    const parent = await ownSequence(tx, ownerId, candidate.sequenceId);
    if (parent.status !== 'active') return undefined;
    const [daily] = await tx
      .select({ n: count() })
      .from(glyphSequenceAttempts)
      .where(
        and(
          eq(glyphSequenceAttempts.ownerId, ownerId),
          gte(glyphSequenceAttempts.createdAt, new Date(now - 86_400_000)),
        ),
      );
    const [recent] = await tx
      .select({ n: count() })
      .from(glyphSequenceAttempts)
      .where(
        and(
          eq(glyphSequenceAttempts.ownerId, ownerId),
          gte(glyphSequenceAttempts.createdAt, new Date(now - 60_000)),
        ),
      );
    const [processing] = await tx
      .select({ n: count() })
      .from(glyphSequenceEnrollments)
      .where(
        and(
          eq(glyphSequenceEnrollments.ownerId, ownerId),
          eq(glyphSequenceEnrollments.status, 'processing'),
        ),
      );
    const pacingDelay = sequenceSendPacingDelay(
      daily.n,
      recent.n,
      processing.n,
    );
    if (pacingDelay > 0) {
      await tx
        .update(glyphSequenceEnrollments)
        .set({
          nextAt: new Date(now + pacingDelay),
          lastError: `Automatic send pacing applied: at most one email per minute and ${MAX_SEQUENCE_SENDS_PER_ROLLING_DAY} per rolling day.`,
        })
        .where(
          and(
            eq(glyphSequenceEnrollments.id, id),
            eq(glyphSequenceEnrollments.ownerId, ownerId),
            eq(glyphSequenceEnrollments.status, 'active'),
          ),
        );
      return undefined;
    }
    const [claimed] = await tx
      .update(glyphSequenceEnrollments)
      .set({
        status: 'processing',
        claimedAt: new Date(now),
        lastError: null,
      })
      .where(
        and(
          eq(glyphSequenceEnrollments.id, id),
          eq(glyphSequenceEnrollments.ownerId, ownerId),
          eq(glyphSequenceEnrollments.status, 'active'),
          lte(glyphSequenceEnrollments.nextAt, new Date(now)),
        ),
      )
      .returning();
    return claimed;
  });
}

export async function runSequenceBatch(
  now = Date.now(),
  stopping = () => false,
) {
  const summary: SequenceWorkerBatchSummary = {
    dueQueueTotal: 0,
    dueCandidates: 0,
    claimed: 0,
    dispatchesCompleted: 0,
    deferred: 0,
    held: 0,
    phaseCounts: {},
  };
  if (stopping()) return summary;
  // A process interrupted after claiming might have submitted email. Never reclaim
  // it as sendable, even if no Gmail ID was persisted.
  await db
    .update(glyphSequenceEnrollments)
    .set({
      status: 'needs_attention',
      lastError:
        'Interrupted send attempt. Review Gmail Sent before taking further action; no automatic resend.',
    })
    .where(
      and(
        eq(glyphSequenceEnrollments.status, 'processing'),
        lt(glyphSequenceEnrollments.claimedAt, new Date(now - 900_000)),
      ),
    );
  const due = await db
    .select({
      id: glyphSequenceEnrollments.id,
      ownerId: glyphSequenceEnrollments.ownerId,
      dueQueueTotal: sql<number>`count(*) over ()::int`,
    })
    .from(glyphSequenceEnrollments)
    .innerJoin(
      glyphSequences,
      and(
        eq(glyphSequences.id, glyphSequenceEnrollments.sequenceId),
        eq(glyphSequences.ownerId, glyphSequenceEnrollments.ownerId),
      ),
    )
    .where(
      and(
        eq(glyphSequences.status, 'active'),
        eq(glyphSequenceEnrollments.status, 'active'),
        lte(glyphSequenceEnrollments.nextAt, new Date(now)),
      ),
    )
    .orderBy(asc(glyphSequenceEnrollments.nextAt))
    .limit(5);
  summary.dueQueueTotal = due[0]?.dueQueueTotal ?? 0;
  summary.dueCandidates = due.length;
  for (const candidate of due) {
    if (stopping()) return summary;
    const enrollment = await claimSequenceEnrollment(
      candidate.ownerId,
      candidate.id,
      now,
    );
    if (!enrollment) {
      summary.deferred++;
      continue;
    }
    summary.claimed++;
    let phase: SequenceDispatchPhase = 'dispatch start';
    try {
      await dispatchSequenceEnrollment(enrollment, (nextPhase) => {
        phase = nextPhase;
        summary.phaseCounts[nextPhase] =
          (summary.phaseCounts[nextPhase] ?? 0) + 1;
      });
      summary.dispatchesCompleted++;
    } catch (error) {
      summary.held++;
      logSafeError(logger, error, `Sequence step held during ${phase}`, 'warn');
      const attempted = await withOwnerTransaction(enrollment.ownerId, (tx) =>
        tx
          .select({ id: glyphSequenceAttempts.id })
          .from(glyphSequenceAttempts)
          .where(
            and(
              eq(glyphSequenceAttempts.ownerId, enrollment.ownerId),
              eq(glyphSequenceAttempts.enrollmentId, enrollment.id),
              eq(glyphSequenceAttempts.step, enrollment.nextStep),
            ),
          )
          .limit(1),
      );
      const failure = attempted.length
        ? `Sequence step failed during ${phase}. Check Gmail Sent before taking action; automatic retries are disabled.`
        : `Pre-send check failed during ${phase}. No message was submitted; verify the related connection or record before resuming.`;
      await finishEnrollment(
        enrollment,
        attempted.length ? 'needs_attention' : 'paused',
        failure,
      );
    }
  }
  return summary;
}

export function startSequenceWorker() {
  // Preview must never deliver queued real mail, even when it has OAuth access.
  const observer = createSequenceWorkerObserver(logger);
  if (process.env.NODE_ENV !== 'production') {
    observer.disabled(process.env.NODE_ENV ?? 'unset');
    return () => {};
  }
  const intervalMs = 60_000;
  observer.started(intervalMs);
  let stopped = false;
  let running = false;
  const run = async () => {
    if (stopped) return;
    if (running) {
      observer.overdue(Date.now());
      return;
    }
    running = true;
    const startedAt = Date.now();
    observer.runStarted(startedAt);
    try {
      const summary = await runSequenceBatch(Date.now(), () => stopped);
      observer.batchFinished(summary, Date.now() - startedAt, Date.now());
    } catch (error) {
      logSafeError(logger, error, 'Sequence worker deferred', 'warn');
      const now = Date.now();
      observer.batchFailed(now - startedAt, now);
    } finally {
      running = false;
    }
  };
  void run();
  const timer = setInterval(() => {
    void run();
  }, intervalMs);
  timer.unref();
  return () => {
    stopped = true;
    clearInterval(timer);
    observer.stopped();
  };
}
