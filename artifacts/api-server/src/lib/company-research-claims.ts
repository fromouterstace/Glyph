import { createHash } from 'node:crypto';
import { and, asc, eq, lt, or, sql } from 'drizzle-orm';
import {
  glyphCompanyResearchJobs as jobs,
  glyphCompanyResearchSettings as settings,
} from '@workspace/db';
import { withOwnerTransaction } from './owner-database';
import { presentResearchJob } from './company-research';
import {
  CompanyResearchError,
  researchClaimInput,
  researchCompleteInput,
  researchFailureInput,
} from './company-research-policy';

const CLAIM_MS = 60 * 60_000;
export async function claimCompanyResearch(ownerId: string, raw: unknown) {
  const { claimId } = researchClaimInput.parse(raw);
  return withOwnerTransaction(ownerId, async (tx) => {
    // One owner-row lock makes identical claim retries deterministic across
    // concurrent calls without holding any lock while external research runs.
    const [configuration] = await tx
      .select()
      .from(settings)
      .where(eq(settings.ownerId, ownerId))
      .for('update');
    if (!configuration?.enabled)
      throw new CompanyResearchError(
        'Company research is disabled. Enable it explicitly before claiming work.',
        409,
      );
    const now = new Date();
    const [existing] = await tx
      .select()
      .from(jobs)
      .where(and(eq(jobs.ownerId, ownerId), eq(jobs.claimId, claimId)));
    if (existing)
      return {
        job: presentResearchJob(existing),
        claimId,
        claimExpiresAt: existing.claimExpiresAt?.toISOString() ?? null,
      };
    await tx
      .update(jobs)
      .set({ status: 'failed', failureCode: 'claim_expired', updatedAt: now })
      .where(
        and(
          eq(jobs.ownerId, ownerId),
          eq(jobs.status, 'claimed'),
          lt(jobs.claimExpiresAt, now),
          sql`${jobs.attempts} >= 5`,
        ),
      );
    const [next] = await tx
      .select()
      .from(jobs)
      .where(
        and(
          eq(jobs.ownerId, ownerId),
          or(
            eq(jobs.status, 'pending'),
            and(eq(jobs.status, 'claimed'), lt(jobs.claimExpiresAt, now)),
          ),
          sql`${jobs.attempts} < 5`,
        ),
      )
      .orderBy(asc(jobs.createdAt), asc(jobs.id))
      .limit(1)
      .for('update', { skipLocked: true });
    if (!next) return { job: null, claimId, claimExpiresAt: null };
    const expires = new Date(now.getTime() + CLAIM_MS);
    const [claimed] = await tx
      .update(jobs)
      .set({
        status: 'claimed',
        claimId,
        claimExpiresAt: expires,
        attempts: next.attempts + 1,
        updatedAt: now,
      })
      .where(and(eq(jobs.id, next.id), eq(jobs.ownerId, ownerId)))
      .returning();
    return {
      job: presentResearchJob(claimed),
      claimId,
      claimExpiresAt: expires.toISOString(),
    };
  });
}

export async function completeCompanyResearch(ownerId: string, raw: unknown) {
  const input = researchCompleteInput.parse(raw);
  const hash = createHash('sha256')
    .update(JSON.stringify(input.result))
    .digest('hex');
  return withOwnerTransaction(ownerId, async (tx) => {
    const [job] = await tx
      .select()
      .from(jobs)
      .where(and(eq(jobs.id, input.jobId), eq(jobs.ownerId, ownerId)))
      .for('update');
    if (!job || job.claimId !== input.claimId)
      throw new CompanyResearchError('Research claim not found.', 404);
    if (job.status === 'completed') {
      if (job.resultHash !== hash)
        throw new CompanyResearchError(
          'Completed research cannot be overwritten.',
          409,
        );
      return { ok: true, job: presentResearchJob(job), duplicate: true };
    }
    if (
      job.status !== 'claimed' ||
      !job.claimExpiresAt ||
      job.claimExpiresAt.getTime() <= Date.now()
    )
      throw new CompanyResearchError(
        'Research claim expired. Reclaim work before submitting.',
        409,
      );
    if (
      Date.parse(input.result.checkedAt) <
      job.createdAt.getTime() - 86_400_000
    )
      throw new CompanyResearchError(
        'Research must be checked for this job, not copied from stale findings.',
      );
    const [completed] = await tx
      .update(jobs)
      .set({
        status: 'completed',
        result: input.result,
        resultHash: hash,
        completedAt: new Date(),
        updatedAt: new Date(),
        failureCode: null,
      })
      .where(and(eq(jobs.id, job.id), eq(jobs.ownerId, ownerId)))
      .returning();
    return { ok: true, job: presentResearchJob(completed), duplicate: false };
  });
}

export async function failCompanyResearch(ownerId: string, raw: unknown) {
  const input = researchFailureInput.parse(raw);
  return withOwnerTransaction(ownerId, async (tx) => {
    const [job] = await tx
      .select()
      .from(jobs)
      .where(and(eq(jobs.id, input.jobId), eq(jobs.ownerId, ownerId)))
      .for('update');
    if (!job || job.claimId !== input.claimId)
      throw new CompanyResearchError('Research claim not found.', 404);
    if (job.status === 'failed' && job.failureCode === input.failureCode)
      return { ok: true };
    if (
      job.status !== 'claimed' ||
      !job.claimExpiresAt ||
      job.claimExpiresAt.getTime() <= Date.now()
    )
      throw new CompanyResearchError(
        'Research claim is no longer active.',
        409,
      );
    await tx
      .update(jobs)
      .set({
        status: 'failed',
        failureCode: input.failureCode,
        updatedAt: new Date(),
      })
      .where(and(eq(jobs.id, job.id), eq(jobs.ownerId, ownerId)));
    return { ok: true };
  });
}
