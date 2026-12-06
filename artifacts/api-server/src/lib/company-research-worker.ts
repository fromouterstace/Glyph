import { and, asc, eq, gt } from 'drizzle-orm';
import { db, glyphCompanyResearchSettings as settings } from '@workspace/db';
import { discoverCompanyResearch } from './company-research-discovery';
import { logger } from './logger';

export const COMPANY_RESEARCH_INTERVAL_MS = 5_000;
const OWNERS_PER_BATCH = 20;
const PAGES_PER_OWNER = 10;

async function scanOwner(ownerId: string, stopping: () => boolean) {
  for (let page = 0; page < PAGES_PER_OWNER && !stopping(); page++) {
    const result = await discoverCompanyResearch(ownerId);
    if (!result.enabled || result.scanComplete) break;
  }
}

// Trusted server-side discovery reads only opted-in owner IDs across accounts.
// All company/job processing stays in the existing owner-bound services.
export async function runCompanyResearchBatch(
  cursor = '',
  stopping: () => boolean = () => false,
) {
  const owners = await db
    .select({ ownerId: settings.ownerId })
    .from(settings)
    .where(and(eq(settings.enabled, true), gt(settings.ownerId, cursor)))
    .orderBy(asc(settings.ownerId))
    .limit(OWNERS_PER_BATCH);
  for (const { ownerId } of owners) {
    if (stopping()) break;
    try {
      await scanOwner(ownerId, stopping);
    } catch {
      logger.error(
        { code: 'company_research_owner_scan_failed' },
        'Company research discovery will retry; existing jobs are retained',
      );
    }
  }
  return owners.length === OWNERS_PER_BATCH
    ? owners[owners.length - 1].ownerId
    : '';
}

export function startCompanyResearchWorker() {
  let stopped = false;
  let running = false;
  let cursor = '';
  const run = () => {
    if (stopped || running) return;
    running = true;
    void runCompanyResearchBatch(cursor, () => stopped)
      .then((next) => {
        cursor = next;
      })
      .catch(() =>
        logger.error(
          { code: 'company_research_discovery_unavailable' },
          'Company research discovery could not run',
        ),
      )
      .finally(() => {
        running = false;
      });
  };
  run();
  const timer = setInterval(run, COMPANY_RESEARCH_INTERVAL_MS);
  timer.unref();
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}
