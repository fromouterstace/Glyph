import { randomUUID } from 'node:crypto';
import { and, eq, lte, or, asc, sql } from 'drizzle-orm';
import {
  db,
  glyphCompanyMonitoring as monitoring,
  glyphCompanyResearch as jobs,
  glyphSdrAutomation as sdrSettings,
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
import {
  evidenceSchema,
  type ResearchEvidence,
} from './company-research-policy';
import { discoverNewCompanies } from './sdr-automation-discovery';
import { enqueueResearchDraft } from './sdr-draft-generation';
import { runSdrDraftBatch } from './sdr-draft-worker';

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
              // pg dates lose PostgreSQL microseconds. Under the owner lock,
              // a due-state predicate safely rejects a scheduler's stale read.
              lte(monitoring.nextAt, new Date()),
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
    const drafting = await tx.execute<{
      count: number;
    }>(sql`SELECT count(*)::int AS count
      FROM glyph_sdr_drafts WHERE status='running' AND lease_until>now()`);
    if (running.length + drafting.rows[0].count >= 2) return null;
    const [row] = await tx
      .select()
      .from(jobs)
      .where(
        and(
          or(
            and(eq(jobs.status, 'queued'), lte(jobs.nextAt, new Date())),
            and(eq(jobs.status, 'running'), lte(jobs.leaseUntil, new Date())),
          ),
          or(
            eq(jobs.automation, false),
            sql`EXISTS(
          SELECT 1 FROM ${sdrSettings} WHERE ${sdrSettings.ownerId}=${jobs.ownerId} AND ${sdrSettings.enabled}=true
        )`,
          ),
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
  return withOwnerTransaction(job.ownerId, async (tx) => {
    const updated = await tx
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
      )
      .returning();
    if (signals && updated[0]) await enqueueResearchDraft(tx, updated[0]);
    return updated;
  });
}

export async function saveResearchEvidence(
  job: NonNullable<Awaited<ReturnType<typeof claimCompanyResearch>>>,
  evidence: ResearchEvidence[],
) {
  const rows = await withOwnerTransaction(job.ownerId, (tx) =>
    tx
      .update(jobs)
      .set({ evidence: JSON.stringify(evidence) })
      .where(
        and(
          eq(jobs.id, job.id),
          eq(jobs.ownerId, job.ownerId),
          eq(jobs.status, 'running'),
          eq(jobs.leaseToken, job.leaseToken!),
        ),
      )
      .returning({ id: jobs.id }),
  );
  return rows.length > 0;
}

export async function runCompanyResearchBatch() {
  await discoverNewCompanies();
  await scheduleCompanyResearch();
  const job = await claimCompanyResearch();
  if (!job) {
    await runSdrDraftBatch();
    return;
  }
  try {
    // Recheck ownership after claim and never include contacts, messages or internal files.
    await researchCompany(job.ownerId, job.domain, true);
    const cached = job.evidence
      ? evidenceSchema.array().max(12).parse(JSON.parse(job.evidence))
      : [];
    const evidence = cached.length
      ? cached
      : await gatherCompanyEvidence(job.domain);
    if (!(await saveResearchEvidence(job, evidence))) return;
    const signals = await analyzeCompanyEvidence(job.domain, evidence);
    await finishCompanyResearch(job, signals);
  } catch {
    await finishCompanyResearch(job, null);
    logger.warn(
      { code: 'company_research_failed' },
      'Company research held without publishing unsupported findings',
    );
  }
  // Drafting must not starve behind a continuous stream of research jobs.
  await runSdrDraftBatch();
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
