import { and, asc, desc, eq, gte, lte, sql } from 'drizzle-orm';
import {
  db,
  glyphSdrAutomation as settings,
  glyphSdrDiscoveries as discoveries,
  glyphCompanyMonitoring as monitoring,
  glyphCompanyResearch as research,
} from '@workspace/db';
import { withOwnerTransaction, type OwnerTransaction } from './owner-database';
import { ownedCompanyDomainsQuery } from './companies';
import { enqueueResearch, lockResearchOwner } from './company-research-store';
import { ResearchError } from './company-research-policy';
import { enqueueResearchDraft } from './sdr-draft-generation';

async function enqueueDiscoveredCompany(
  tx: OwnerTransaction,
  ownerId: string,
  domain: string,
  baselineAt: Date,
) {
  const [completed] = await tx
    .select()
    .from(research)
    .where(
      and(
        eq(research.ownerId, ownerId),
        eq(research.domain, domain),
        eq(research.status, 'completed'),
        gte(research.createdAt, baselineAt),
      ),
    )
    .orderBy(desc(research.createdAt))
    .limit(1);
  const researchId =
    completed?.id ?? (await enqueueResearch(tx, ownerId, domain, true));
  await tx
    .insert(monitoring)
    .values({ ownerId, domain, enabled: false })
    .onConflictDoNothing();
  await tx
    .update(discoveries)
    .set({ state: 'queued', researchId })
    .where(
      and(eq(discoveries.ownerId, ownerId), eq(discoveries.domain, domain)),
    );
  if (completed) await enqueueResearchDraft(tx, completed);
}

async function discoverOwnerCompanies(ownerId: string) {
  return withOwnerTransaction(ownerId, async (tx) => {
    await lockResearchOwner(tx, ownerId);
    const [setting] = await tx
      .select()
      .from(settings)
      .where(eq(settings.ownerId, ownerId))
      .for('update');
    if (!setting?.enabled || !setting.baselineAt || setting.nextAt > new Date())
      return;
    await tx
      .update(settings)
      .set({ nextAt: new Date(Date.now() + 60_000) })
      .where(eq(settings.ownerId, ownerId));
    await tx.execute(sql`INSERT INTO glyph_sdr_discoveries(owner_id,domain,state)
      SELECT ${ownerId}, candidate.domain, 'pending'
      FROM (${ownedCompanyDomainsQuery(ownerId)}) candidate
      ON CONFLICT (owner_id,domain) DO NOTHING`);
    const pending = await tx
      .select()
      .from(discoveries)
      .where(
        and(
          eq(discoveries.ownerId, ownerId),
          eq(discoveries.state, 'pending'),
          lte(discoveries.nextAt, new Date()),
        ),
      )
      .orderBy(asc(discoveries.createdAt), asc(discoveries.domain))
      .limit(10)
      .for('update');
    for (const row of pending) {
      try {
        await enqueueDiscoveredCompany(
          tx,
          ownerId,
          row.domain,
          setting.baselineAt,
        );
      } catch (error) {
        if (!(error instanceof ResearchError) || error.status !== 429)
          throw error;
        await tx
          .update(discoveries)
          .set({ nextAt: new Date(Date.now() + 3_600_000) })
          .where(
            and(
              eq(discoveries.ownerId, ownerId),
              eq(discoveries.state, 'pending'),
            ),
          );
        break;
      }
    }
  });
}

export async function discoverNewCompanies() {
  const due = await db
    .select({ ownerId: settings.ownerId })
    .from(settings)
    .where(and(eq(settings.enabled, true), lte(settings.nextAt, new Date())))
    .orderBy(asc(settings.nextAt))
    .limit(10);
  for (const row of due) await discoverOwnerCompanies(row.ownerId);
}
