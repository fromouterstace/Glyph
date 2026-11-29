import { randomUUID } from 'node:crypto';
import { and, asc, eq, lte, or, sql } from 'drizzle-orm';
import { db, glyphSkillRuns as runs, type SkillRunRow } from '@workspace/db';
import { withOwnerTransaction } from './owner-database';
import { executeSkillRun } from './skill-run-provider';
import { SkillRunError } from './skill-run-policy';
import { logger } from './logger';

export async function claimSkillRun() {
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext('sdr-workers'))`,
    );
    const active = await tx
      .select({ id: runs.id })
      .from(runs)
      .where(and(eq(runs.status, 'running'), sql`${runs.leaseUntil} > now()`))
      .limit(2);
    if (active.length >= 2) return null;
    const [row] = await tx
      .select()
      .from(runs)
      .where(
        or(
          and(eq(runs.status, 'queued'), lte(runs.nextAt, new Date())),
          and(eq(runs.status, 'running'), lte(runs.leaseUntil, new Date())),
        ),
      )
      .orderBy(asc(runs.createdAt))
      .limit(1)
      .for('update', { skipLocked: true });
    if (!row) return null;
    const exhausted = row.attempts >= 3;
    const [claimed] = await tx
      .update(runs)
      .set({
        status: exhausted ? 'failed' : 'running',
        error: exhausted
          ? 'Repeated interruptions stopped this run. You can start a new run.'
          : null,
        attempts: row.attempts + 1,
        updatedAt: new Date(),
        leaseToken: exhausted ? null : randomUUID(),
        leaseUntil: exhausted ? null : new Date(Date.now() + 180_000),
      })
      .where(eq(runs.id, row.id))
      .returning();
    return exhausted ? null : claimed;
  });
}

export async function finishSkillRun(
  job: SkillRunRow,
  result: string | null,
  retryable = false,
) {
  const retry = result === null && retryable && job.attempts < 3;
  return withOwnerTransaction(job.ownerId, (tx) =>
    tx
      .update(runs)
      .set({
        status: result !== null ? 'completed' : retry ? 'queued' : 'failed',
        result,
        error:
          result !== null
            ? null
            : retry
              ? 'Claude is temporarily unavailable. A bounded retry is queued.'
              : 'The draft could not be completed. Check the context and start a new run.',
        leaseToken: null,
        leaseUntil: null,
        updatedAt: new Date(),
        nextAt: new Date(Date.now() + 30_000 * 2 ** job.attempts),
      })
      .where(
        and(
          eq(runs.id, job.id),
          eq(runs.ownerId, job.ownerId),
          eq(runs.status, 'running'),
          eq(runs.leaseToken, job.leaseToken!),
        ),
      ),
  );
}

function retryable(error: unknown) {
  if (error instanceof SkillRunError) return false;
  if (!(error instanceof Error)) return false;
  const status = 'status' in error ? error.status : null;
  return (
    status === 429 ||
    (typeof status === 'number' && status >= 500) ||
    ['APIConnectionError', 'APIConnectionTimeoutError'].includes(error.name)
  );
}

export async function runSkillBatch() {
  const job = await claimSkillRun();
  if (!job) return;
  try {
    await finishSkillRun(job, await executeSkillRun(job));
  } catch (error) {
    await finishSkillRun(job, null, retryable(error));
    logger.warn(
      { code: 'sdr_draft_failed' },
      'Skill draft held; no external actions performed',
    );
  }
}

export function startSkillWorker() {
  let running = false;
  const timer = setInterval(() => {
    if (running) return;
    running = true;
    void runSkillBatch()
      .catch(() => {
        logger.warn(
          { code: 'sdr_storage_unavailable' },
          'Skill worker unavailable',
        );
      })
      .finally(() => {
        running = false;
      });
  }, 10_000);
  timer.unref();
  return () => clearInterval(timer);
}
