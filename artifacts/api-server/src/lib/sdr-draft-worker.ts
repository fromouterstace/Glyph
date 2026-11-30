import { randomUUID } from 'node:crypto';
import { and, asc, eq, lte, or, sql } from 'drizzle-orm';
import {
  db,
  glyphSdrDrafts as drafts,
  glyphSdrAutomation as settings,
  glyphCompanyResearch as research,
} from '@workspace/db';
import { withOwnerTransaction } from './owner-database';
import { researchCompany } from './company-research-store';
import { generateSdrDraft } from './sdr-draft-generation';
import { logger } from './logger';
import { skillRevision } from './anthropic-skills';

export async function claimSdrDraft() {
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext('company-research-workers'))`,
    );
    const capacity = await tx.execute<{ count: number }>(sql`
      SELECT (
        (SELECT count(*) FROM glyph_company_research WHERE status='running' AND lease_until>now())+
        (SELECT count(*) FROM glyph_sdr_drafts WHERE status='running' AND lease_until>now())
      )::int AS count`);
    if (capacity.rows[0].count >= 2) return null;
    const [row] = await tx
      .select()
      .from(drafts)
      .where(
        and(
          or(
            and(eq(drafts.status, 'queued'), lte(drafts.nextAt, new Date())),
            and(
              eq(drafts.status, 'running'),
              lte(drafts.leaseUntil, new Date()),
            ),
          ),
          or(
            eq(drafts.automatic, false),
            sql`EXISTS(SELECT 1 FROM ${settings} WHERE ${settings.ownerId}=${drafts.ownerId} AND ${settings.enabled}=true)`,
          ),
        ),
      )
      .orderBy(asc(drafts.createdAt))
      .limit(1)
      .for('update', { skipLocked: true });
    if (!row) return null;
    const expired = row.attempts >= 3;
    const [claimed] = await tx
      .update(drafts)
      .set({
        status: expired ? 'failed' : 'running',
        error: expired
          ? 'Drafting stopped after repeated interruptions. Retry after reviewing settings.'
          : null,
        leaseToken: expired ? null : randomUUID(),
        leaseUntil: expired ? null : new Date(Date.now() + 180_000),
        attempts: row.attempts + 1,
        updatedAt: new Date(),
      })
      .where(eq(drafts.id, row.id))
      .returning();
    return expired ? null : claimed;
  });
}

type ClaimedDraft = NonNullable<Awaited<ReturnType<typeof claimSdrDraft>>>;
export async function finishSdrDraft(
  row: ClaimedDraft,
  result: Awaited<ReturnType<typeof generateSdrDraft>> | null,
) {
  return withOwnerTransaction(row.ownerId, async (tx) => {
    const retry = !result && row.attempts < 3;
    return tx
      .update(drafts)
      .set({
        status: result ? result.status : retry ? 'queued' : 'failed',
        steps: result?.emails ?? [],
        sources: result?.sources ?? [],
        skillIds: result?.skills ?? [],
        error: result
          ? result.status === 'insufficient'
            ? result.reason
            : null
          : 'Draft generation was unavailable or could not be validated. No approval or enrollment occurred.',
        leaseToken: null,
        leaseUntil: null,
        updatedAt: new Date(),
        nextAt: new Date(Date.now() + 30_000 * 2 ** row.attempts),
      })
      .where(
        and(
          eq(drafts.id, row.id),
          eq(drafts.ownerId, row.ownerId),
          eq(drafts.status, 'running'),
          eq(drafts.leaseToken, row.leaseToken!),
          eq(drafts.revision, row.revision),
        ),
      );
  });
}

export async function runSdrDraftBatch() {
  const row = await claimSdrDraft();
  if (!row) return;
  try {
    await researchCompany(row.ownerId, row.domain, true);
    if (row.skillRevision !== skillRevision)
      throw new Error('sdr_skill_revision_changed');
    const [source] = await withOwnerTransaction(row.ownerId, (tx) =>
      tx
        .select()
        .from(research)
        .where(
          and(
            eq(research.id, row.researchId),
            eq(research.ownerId, row.ownerId),
            eq(research.domain, row.domain),
            eq(research.status, 'completed'),
          ),
        ),
    );
    const evidence = source?.evidence ? JSON.parse(source.evidence) : [];
    await finishSdrDraft(row, await generateSdrDraft(row, evidence));
  } catch {
    logger.warn(
      { code: 'sdr_generation_unavailable' },
      'SDR draft generation unavailable',
    );
    await finishSdrDraft(row, null);
  }
}
