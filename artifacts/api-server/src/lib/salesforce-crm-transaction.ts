import { sql } from 'drizzle-orm';
import { db } from '@workspace/db';
import type { OwnerTransaction } from './owner-database';

/**
 * Narrow capability for short, serialized CRM-sync state transactions.
 * Provider reads and writes must happen outside this boundary.
 */
export function withCrmSyncTransaction<T>(
  work: (tx: OwnerTransaction) => Promise<T>,
) {
  return db.transaction(async (tx) => {
    // Keep the lock and capability setup order stable across quota holds,
    // mirror commits, resets and manual sync requests.
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext('glyph-salesforce-crm-identity'))`,
    );
    await tx.execute(
      sql`SELECT set_config('glyph.salesforce_crm_sync','true',true)`,
    );
    return work(tx);
  });
}
