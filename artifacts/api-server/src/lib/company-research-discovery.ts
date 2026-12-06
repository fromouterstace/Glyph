import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import {
  glyphCompanyResearchJobs as jobs,
  glyphCompanyResearchSettings as settings,
} from '@workspace/db';
import { withOwnerTransaction } from './owner-database';
import { companyResearchBaseline, companyResearchCatalog } from './companies';

export async function researchSettings(ownerId: string) {
  return withOwnerTransaction(ownerId, async (tx) => {
    const [row] = await tx
      .select()
      .from(settings)
      .where(eq(settings.ownerId, ownerId));
    return (
      row ?? { ownerId, enabled: false, baselineComplete: false, cursor: '' }
    );
  });
}
export async function configureResearch(ownerId: string, enabled: boolean) {
  const previous = await researchSettings(ownerId);
  // Capture the existing directory BEFORE reporting automation enabled.
  // Otherwise a new company added before the first worker/MCP scan would be
  // incorrectly baselined away instead of triggering research.
  const baseline =
    enabled && !previous.baselineComplete
      ? await companyResearchBaseline(ownerId)
      : [];
  return withOwnerTransaction(ownerId, async (tx) => {
    await tx
      .insert(settings)
      .values({ ownerId })
      .onConflictDoNothing({ target: settings.ownerId });
    const [locked] = await tx
      .select()
      .from(settings)
      .where(eq(settings.ownerId, ownerId))
      .for('update');
    if (enabled && !locked.baselineComplete) {
      for (let offset = 0; offset < baseline.length; offset += 200)
        await tx
          .insert(jobs)
          .values(
            baseline
              .slice(offset, offset + 200)
              .map((company) =>
                researchCompanyValues(ownerId, company, 'observed'),
              ),
          )
          .onConflictDoNothing({ target: [jobs.ownerId, jobs.companyId] });
    }
    const [row] = await tx
      .update(settings)
      .set({
        enabled,
        baselineComplete: locked.baselineComplete || enabled,
        cursor: enabled && !locked.baselineComplete ? '' : locked.cursor,
        updatedAt: new Date(),
      })
      .where(eq(settings.ownerId, ownerId))
      .returning();
    return { enabled: row.enabled, baselineComplete: row.baselineComplete };
  });
}
export function researchCompanyValues(
  ownerId: string,
  company: {
    id: string;
    name: string;
    domain: string | null;
    website: string;
  },
  status: 'pending' | 'observed',
) {
  return {
    id: randomUUID(),
    ownerId,
    companyId: company.id,
    companyName: company.name,
    domain: company.domain,
    website:
      company.website || (company.domain ? `https://${company.domain}` : ''),
    status,
  };
}

// The server worker and optional MCP discovery both use this duplicate-safe
// reconciler. GET requests never enqueue jobs. The catalog covers every source.
export async function discoverCompanyResearch(ownerId: string) {
  const state = await researchSettings(ownerId);
  if (!state.enabled)
    return {
      enabled: false,
      discovered: 0,
      baselineComplete: state.baselineComplete,
      scanComplete: false,
    };
  const companies = await companyResearchCatalog(ownerId, state.cursor);
  return withOwnerTransaction(ownerId, async (tx) => {
    const [locked] = await tx
      .select()
      .from(settings)
      .where(eq(settings.ownerId, ownerId))
      .for('update');
    if (!sameDiscoveryState(locked, state)) return skippedDiscovery(locked);
    let discovered = 0;
    if (companies.length) {
      const inserted = await tx
        .insert(jobs)
        .values(
          companies.map((company) =>
            researchCompanyValues(
              ownerId,
              company,
              state.baselineComplete ? 'pending' : 'observed',
            ),
          ),
        )
        .onConflictDoNothing({ target: [jobs.ownerId, jobs.companyId] })
        .returning({ id: jobs.id });
      discovered = state.baselineComplete ? inserted.length : 0;
    }
    const complete = companies.length < 200;
    await tx
      .update(settings)
      .set({
        cursor: complete ? '' : companies[companies.length - 1].id,
        baselineComplete: state.baselineComplete || complete,
        updatedAt: new Date(),
      })
      .where(eq(settings.ownerId, ownerId));
    return {
      enabled: true,
      discovered,
      baselineComplete: state.baselineComplete || complete,
      scanComplete: complete,
    };
  });
}
function sameDiscoveryState(
  current: typeof settings.$inferSelect | undefined,
  expected: { cursor: string; baselineComplete: boolean },
) {
  return (
    !!current?.enabled &&
    current.cursor === expected.cursor &&
    current.baselineComplete === expected.baselineComplete
  );
}

function skippedDiscovery(current: typeof settings.$inferSelect | undefined) {
  return {
    enabled: current?.enabled ?? false,
    discovered: 0,
    baselineComplete: current?.baselineComplete ?? false,
    scanComplete: false,
  };
}
