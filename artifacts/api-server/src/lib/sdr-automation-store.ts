import { and, eq, inArray, sql } from 'drizzle-orm';
import {
  glyphSdrAutomation as settings,
  glyphSdrDiscoveries as discoveries,
  glyphSdrDrafts as drafts,
  glyphCompanyResearch as research,
} from '@workspace/db';
import {
  GetSdrAutomationResponse,
  UpdateSdrAutomationBody,
} from '@workspace/api-zod';
import { withOwnerTransaction } from './owner-database';
import { ownedCompanyDomainsQuery } from './companies';
import { lockResearchOwner } from './company-research-store';
import { automationNotice, SdrOutreachError } from './sdr-outreach-policy';

export function readSdrAutomation(ownerId: string) {
  return withOwnerTransaction(ownerId, async (tx) => {
    const [row] = await tx
      .select()
      .from(settings)
      .where(eq(settings.ownerId, ownerId));
    const [waiting] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(discoveries)
      .where(
        and(eq(discoveries.ownerId, ownerId), eq(discoveries.state, 'pending')),
      );
    const [generating] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(drafts)
      .where(
        and(
          eq(drafts.ownerId, ownerId),
          inArray(drafts.status, ['queued', 'running']),
        ),
      );
    const [researching] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(research)
      .where(
        and(
          eq(research.ownerId, ownerId),
          eq(research.automation, true),
          inArray(research.status, ['queued', 'running']),
        ),
      );
    return GetSdrAutomationResponse.parse({
      enabled: row?.enabled ?? false,
      offering: row?.offering ?? '',
      baselineAt: row?.baselineAt?.toISOString() ?? null,
      dailyLimit: 10,
      pending: waiting.count + generating.count + researching.count,
      notice: automationNotice,
    });
  });
}

export async function updateSdrAutomation(ownerId: string, body: unknown) {
  const parsed = UpdateSdrAutomationBody.strict().safeParse(body);
  if (!parsed.success)
    throw new SdrOutreachError(
      400,
      'Choose automation settings and supply offering context.',
    );
  const { enabled, confirmed } = parsed.data;
  const offering = parsed.data.offering.trim();
  if (enabled && (!confirmed || offering.length < 30))
    throw new SdrOutreachError(
      400,
      'Supply at least 30 characters of offering context and confirm usage before enabling.',
    );
  await withOwnerTransaction(ownerId, async (tx) => {
    await lockResearchOwner(tx, ownerId);
    const [previous] = await tx
      .select()
      .from(settings)
      .where(eq(settings.ownerId, ownerId))
      .for('update');
    const risingEdge = enabled && !previous?.enabled;
    if (risingEdge) {
      // Baseline all currently visible owned domains atomically. No paid backfill.
      await tx.execute(sql`INSERT INTO glyph_sdr_discoveries(owner_id,domain,state)
        SELECT ${ownerId}, candidate.domain, 'baseline'
        FROM (${ownedCompanyDomainsQuery(ownerId)}) candidate
        ON CONFLICT (owner_id,domain) DO NOTHING`);
    }
    const baselineAt = risingEdge ? new Date() : (previous?.baselineAt ?? null);
    await tx
      .insert(settings)
      .values({ ownerId, enabled, offering, baselineAt })
      .onConflictDoUpdate({
        target: settings.ownerId,
        set: {
          enabled,
          offering,
          baselineAt,
          nextAt: new Date(),
          updatedAt: new Date(),
        },
      });
  });
  return readSdrAutomation(ownerId);
}
