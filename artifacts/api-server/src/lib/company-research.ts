import { and, asc, desc, eq, inArray, isNotNull } from 'drizzle-orm';
import { glyphCompanyResearchJobs as jobs } from '@workspace/db';
import { GetCompanyResearchResponse } from '@workspace/api-zod';
import { withOwnerTransaction } from './owner-database';
import { withSharedReadTransaction } from './shared-read-database';
import { companyResearchIdentity } from './companies';
import {
  researchCompanyValues,
  researchSettings,
} from './company-research-discovery';
import {
  CompanyResearchError,
  companyResearchResultInput,
} from './company-research-policy';

export type ResearchJob = typeof jobs.$inferSelect;
export function presentResearchJob(row: ResearchJob) {
  return {
    id: row.id,
    companyId: row.companyId,
    companyName: row.companyName,
    domain: row.domain,
    website: row.website,
    status: row.status,
    attempts: row.attempts,
    failureCode: row.failureCode,
    claimExpiresAt: row.claimExpiresAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
async function requireCompany(ownerId: string, companyId: string) {
  const company = await companyResearchIdentity(ownerId, companyId);
  if (!company) throw new CompanyResearchError('Company not found.', 404);
  return company;
}
export async function companyResearchView(ownerId: string, companyId: string) {
  await requireCompany(ownerId, companyId);
  const [own, completed] = await Promise.all([
    withOwnerTransaction(ownerId, (tx) =>
      tx
        .select()
        .from(jobs)
        .where(and(eq(jobs.ownerId, ownerId), eq(jobs.companyId, companyId)))
        .limit(1),
    ),
    withSharedReadTransaction(ownerId, (tx) =>
      tx
        .select({ result: jobs.result, completedAt: jobs.completedAt })
        .from(jobs)
        .where(
          and(
            eq(jobs.companyId, companyId),
            eq(jobs.status, 'completed'),
            isNotNull(jobs.completedAt),
          ),
        )
        .orderBy(desc(jobs.completedAt), desc(jobs.id))
        .limit(1),
    ),
  ]);
  return GetCompanyResearchResponse.parse({
    companyId,
    job: own[0] ? presentResearchJob(own[0]) : null,
    result: completed[0]
      ? companyResearchResultInput.parse(completed[0].result)
      : null,
    completedAt: completed[0]?.completedAt?.toISOString() ?? null,
  });
}
export async function requestCompanyResearch(
  ownerId: string,
  companyId: string,
) {
  const company = await requireCompany(ownerId, companyId);
  if (!(await researchSettings(ownerId)).enabled)
    throw new CompanyResearchError(
      'Enable company research before requesting work.',
      409,
    );
  await withOwnerTransaction(ownerId, async (tx) => {
    await tx
      .insert(jobs)
      .values(researchCompanyValues(ownerId, company, 'pending'))
      .onConflictDoNothing({ target: [jobs.ownerId, jobs.companyId] });
    const [row] = await tx
      .select()
      .from(jobs)
      .where(and(eq(jobs.ownerId, ownerId), eq(jobs.companyId, companyId)))
      .for('update');
    if (row.status === 'completed')
      throw new CompanyResearchError(
        'Completed research is retained and cannot be overwritten.',
        409,
      );
    if (['observed', 'failed'].includes(row.status))
      await tx
        .update(jobs)
        .set({
          status: 'pending',
          attempts: 0,
          claimId: null,
          claimExpiresAt: null,
          updatedAt: new Date(),
        })
        .where(and(eq(jobs.id, row.id), eq(jobs.ownerId, ownerId)));
  });
  return companyResearchView(ownerId, companyId);
}
export async function listCompanyResearchJobs(
  ownerId: string,
  offset: number,
  limit: number,
  status?: 'pending' | 'claimed' | 'completed' | 'failed',
) {
  const rows = await withOwnerTransaction(ownerId, (tx) =>
    tx
      .select()
      .from(jobs)
      .where(
        and(
          eq(jobs.ownerId, ownerId),
          inArray(
            jobs.status,
            status ? [status] : ['pending', 'claimed', 'failed'],
          ),
        ),
      )
      .orderBy(asc(jobs.createdAt), asc(jobs.id))
      .offset(offset)
      .limit(limit + 1),
  );
  return {
    jobs: rows.slice(0, limit).map(presentResearchJob),
    offset,
    limit,
    hasMore: rows.length > limit,
  };
}
