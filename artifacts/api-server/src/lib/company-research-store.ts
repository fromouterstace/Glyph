import { randomUUID } from 'node:crypto';
import { and, eq, desc, sql, gte, or, inArray } from 'drizzle-orm';
import {
  glyphCompanyMonitoring as monitoring,
  glyphCompanyResearch as jobs,
  glyphSdrDiscoveries as discoveries,
} from '@workspace/db';
import { withOwnerTransaction, type OwnerTransaction } from './owner-database';
import { withSharedReadTransaction } from './shared-read-database';
import { companyDetail } from './companies';
import {
  ResearchError,
  researchNotice,
  isReadinessSignal,
} from './company-research-policy';
import { GetCompanyResearchResponse } from '@workspace/api-zod';

export async function researchCompany(
  ownerId: string,
  domain: string,
  write = false,
) {
  const detail = await companyDetail(ownerId, domain, 0, true);
  if (!detail) throw new ResearchError(404, 'Company not found.');
  if (write && !detail.company.canEdit)
    throw new ResearchError(
      403,
      'Only an authorized company owner can request research.',
    );
  return detail.company;
}

export async function readCompanyResearch(ownerId: string, domain: string) {
  const company = await researchCompany(ownerId, domain);
  return withSharedReadTransaction(ownerId, async (tx) => {
    const settings = await tx
      .select()
      .from(monitoring)
      .where(eq(monitoring.domain, domain))
      .orderBy(
        sql`(${monitoring.ownerId} = ${ownerId}) DESC`,
        monitoring.ownerId,
      )
      .limit(1);
    // Prefer the viewer's research; otherwise show the selected shared owner's.
    const selectedOwner = settings[0]?.ownerId ?? ownerId;
    const rows = await tx
      .select()
      .from(jobs)
      .where(and(eq(jobs.domain, domain), eq(jobs.ownerId, selectedOwner)))
      .orderBy(desc(jobs.createdAt), desc(jobs.id))
      .limit(30);
    const successful = await tx
      .select()
      .from(jobs)
      .where(
        and(
          eq(jobs.domain, domain),
          eq(jobs.ownerId, selectedOwner),
          eq(jobs.status, 'completed'),
        ),
      )
      .orderBy(desc(jobs.createdAt), desc(jobs.id))
      .limit(10);
    return presentResearch(
      company.canEdit,
      settings[0]?.ownerId === ownerId ? settings[0].enabled : false,
      rows[0],
      successful,
    );
  });
}

function presentResearch(
  canEdit: boolean,
  enabled: boolean,
  latest: typeof jobs.$inferSelect | undefined,
  successful: (typeof jobs.$inferSelect)[],
) {
  const response = GetCompanyResearchResponse.parse({
    canEdit,
    enabled,
    status: latest?.status ?? 'idle',
    updatedAt: latest?.updatedAt.toISOString() ?? null,
    error: latest?.error ?? null,
    signals: successful[0]?.signals ?? [],
    history: successful.slice(0, 10).map((row) => ({
      completedAt: row.completedAt!.toISOString(),
      signals: row.signals,
    })),
    notice: researchNotice,
  });
  return {
    ...response,
    signals: response.signals.filter(isReadinessSignal),
    history: response.history.map((snapshot) => ({
      ...snapshot,
      signals: snapshot.signals.filter(isReadinessSignal),
    })),
  };
}

export async function lockResearchOwner(tx: OwnerTransaction, ownerId: string) {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtext(${'company-research:' + ownerId}))`,
  );
}

export async function enqueueResearch(
  tx: OwnerTransaction,
  ownerId: string,
  domain: string,
  automation = false,
) {
  await lockResearchOwner(tx, ownerId);
  const now = new Date();
  const dayStart = new Date(now);
  dayStart.setUTCHours(0, 0, 0, 0);
  const recent = await tx
    .select()
    .from(jobs)
    .where(
      and(
        eq(jobs.ownerId, ownerId),
        or(
          gte(
            jobs.createdAt,
            new Date(Math.min(dayStart.getTime(), now.getTime() - 900_000)),
          ),
          inArray(jobs.status, ['queued', 'running']),
        ),
      ),
    );
  const active = recent.find(
    (row) =>
      row.domain === domain && ['queued', 'running'].includes(row.status),
  );
  if (active) {
    if (!automation && active.automation)
      await tx
        .update(jobs)
        .set({ automation: false })
        .where(eq(jobs.id, active.id));
    return active.id;
  }
  if (recent.filter((row) => row.createdAt >= dayStart).length >= 10)
    throw new ResearchError(
      429,
      'Daily research limit reached: 10 checks per account per UTC day.',
    );
  if (
    recent.some(
      (row) =>
        row.domain === domain &&
        now.getTime() - row.createdAt.getTime() < 900_000,
    )
  )
    throw new ResearchError(
      429,
      'Wait 15 minutes between checks for this company.',
    );
  const id = randomUUID();
  await tx.insert(jobs).values({ id, ownerId, domain, automation });
  return id;
}

export async function requestResearch(ownerId: string, domain: string) {
  await researchCompany(ownerId, domain, true);
  await withOwnerTransaction(ownerId, async (tx) => {
    await lockResearchOwner(tx, ownerId);
    await tx
      .insert(monitoring)
      .values({ ownerId, domain })
      .onConflictDoNothing();
    const researchId = await enqueueResearch(tx, ownerId, domain);
    await tx
      .insert(discoveries)
      .values({ ownerId, domain, state: 'manual', researchId })
      .onConflictDoUpdate({
        target: [discoveries.ownerId, discoveries.domain],
        set: { state: 'manual', researchId },
      });
  });
}

export async function setCompanyMonitoring(
  ownerId: string,
  domain: string,
  enabled: boolean,
) {
  await researchCompany(ownerId, domain, true);
  await withOwnerTransaction(ownerId, async (tx) => {
    await lockResearchOwner(tx, ownerId);
    const enabledRows = await tx
      .select()
      .from(monitoring)
      .where(
        and(eq(monitoring.ownerId, ownerId), eq(monitoring.enabled, true)),
      );
    if (
      enabled &&
      enabledRows.length >= 10 &&
      !enabledRows.some((row) => row.domain === domain)
    )
      throw new ResearchError(429, 'Monitor at most 10 companies per account.');
    await tx
      .insert(monitoring)
      .values({
        ownerId,
        domain,
        enabled,
        nextAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [monitoring.ownerId, monitoring.domain],
        set: { enabled, nextAt: new Date() },
      });
  });
}
