import { randomUUID } from 'node:crypto';
import { and, eq, lte, or, asc, sql } from 'drizzle-orm';
import {
  db,
  glyphCompanyMonitoring as monitoring,
  glyphCompanyResearch as jobs,
} from '@workspace/db';
import { withOwnerTransaction } from './owner-database';
import {
  enqueueResearch,
  researchCompany,
  lockResearchOwner,
} from './company-research-store';
import { ResearchError } from './company-research-policy';
import {
  gatherCompanyEvidence,
  analyzeCompanyEvidence,
} from './company-research-provider';
import { logger } from './logger';

export async function scheduleCompanyResearch() {
  const due = await db
    .select()
    .from(monitoring)
    .where(
      and(eq(monitoring.enabled, true), lte(monitoring.nextAt, new Date())),
    )
    .orderBy(asc(monitoring.nextAt))
    .limit(10);
  for (const row of due) {
    try {
      await researchCompany(row.ownerId, row.domain, true);
      await withOwnerTransaction(row.ownerId, async (tx) => {
        await lockResearchOwner(tx, row.ownerId);
        const [claimed] = await tx
          .update(monitoring)
          .set({
            nextAt: new Date(Date.now() + 86_400_000),
          })
          .where(
            and(
              eq(monitoring.ownerId, row.ownerId),
              eq(monitoring.domain, row.domain),
              eq(monitoring.enabled, true),
              eq(monitoring.nextAt, row.nextAt),
            ),
          )
          .returning();
        if (claimed) await enqueueResearch(tx, row.ownerId, row.domain);
      });
    } catch (error) {
      if (!(error instanceof ResearchError)) throw error;
      // No tight retry loop for quotas or lost access; opt-out remains persisted.
      await withOwnerTransaction(row.ownerId, (tx) =>
        tx
          .update(monitoring)
          .set({
            nextAt: new Date(Date.now() + 86_400_000),
            ...(error.status === 403 || error.status === 404
              ? { enabled: false }
              : {}),
          })
          .where(
            and(
              eq(monitoring.ownerId, row.ownerId),
              eq(monitoring.domain, row.domain),
            ),
          ),
      );
    }
  }
}

export async function claimCompanyResearch() {
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext('company-research-workers'))`,
    );
    const running = await tx
      .select({ id: jobs.id })
      .from(jobs)
      .where(and(eq(jobs.status, 'running'), sql`${jobs.leaseUntil} > now()`))
      .limit(2);
    if (running.length >= 2) return null;
    const [row] = await tx
      .select()
      .from(jobs)
      .where(
        or(
          and(eq(jobs.status, 'queued'), lte(jobs.nextAt, new Date())),
          and(eq(jobs.status, 'running'), lte(jobs.leaseUntil, new Date())),
        ),
      )
      .orderBy(asc(jobs.createdAt))
      .limit(1)
      .for('update', { skipLocked: true });
    if (!row) return null;
    const expired = row.attempts >= 3;
    const [claimed] = await tx
      .update(jobs)
      .set({
        status: expired ? 'failed' : 'running',
        error: expired
          ? 'Research stopped after repeated interruptions. Request a new check later.'
          : null,
        leaseToken: expired ? null : randomUUID(),
        leaseUntil: expired ? null : new Date(Date.now() + 180_000),
        updatedAt: new Date(),
        attempts: row.attempts + 1,
      })
      .where(eq(jobs.id, row.id))
      .returning();
    return expired ? null : claimed;
  });
}

export async function finishCompanyResearch(
  job: NonNullable<Awaited<ReturnType<typeof claimCompanyResearch>>>,
  signals: unknown[] | null,
) {
  const retry = !signals && job.attempts < 3;
  return withOwnerTransaction(job.ownerId, (tx) =>
    tx
      .update(jobs)
      .set({
        status: signals ? 'completed' : retry ? 'queued' : 'failed',
        signals: signals ?? [],
        error: signals
          ? null
          : 'Research could not be verified. The source or AI provider may be unavailable; retry after the cooldown.',
        updatedAt: new Date(),
        completedAt: signals ? new Date() : null,
        nextAt: new Date(Date.now() + 30_000 * 2 ** job.attempts),
        leaseToken: null,
        leaseUntil: null,
      })
      .where(
        and(
          eq(jobs.id, job.id),
          eq(jobs.ownerId, job.ownerId),
          eq(jobs.status, 'running'),
          eq(jobs.leaseToken, job.leaseToken!),
        ),
      ),
  );
}

export async function runCompanyResearchBatch() {
  await scheduleCompanyResearch();
  const job = await claimCompanyResearch();
  if (!job) return;
  try {
    // Recheck ownership after claim and never include contacts, messages or internal files.
    await researchCompany(job.ownerId, job.domain, true);
    const evidence = await gatherCompanyEvidence(job.domain);
    const signals = await analyzeCompanyEvidence(job.domain, evidence);
    await finishCompanyResearch(job, signals);
  } catch {
    await finishCompanyResearch(job, null);
    logger.warn(
      { code: 'company_research_failed' },
      'Company research held without publishing unsupported findings',
    );
  }
}

export function startCompanyResearchWorker() {
  let running = false;
  let stopped = false;
  const timer = setInterval(() => {
    if (running || stopped) return;
    running = true;
    void runCompanyResearchBatch()
      .catch(() => {
        logger.warn(
          { code: 'company_research_unavailable' },
          'Company research worker unavailable',
        );
      })
      .finally(() => {
        running = false;
      });
  }, 15_000);
  timer.unref();
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}
