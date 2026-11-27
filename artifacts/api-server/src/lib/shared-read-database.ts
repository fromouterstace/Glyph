import { sql } from 'drizzle-orm';
import { db } from '@workspace/db';
import type { OwnerTransaction } from './owner-database';

/**
 * Only authenticated, explicitly shared resource readers may use this scope.
 * This does not grant access to mailbox bodies, tokens, or mutation services.
 * READ ONLY is enforced by PostgreSQL, not merely by naming conventions.
 * RLS provisioning must separately allow these selected shared resources;
 * this scope never disables RLS or changes database roles.
 */
export async function withSharedReadTransaction<T>(
  viewerId: string,
  work: (transaction: OwnerTransaction) => Promise<T>,
): Promise<T> {
  if (!viewerId || viewerId.trim() !== viewerId)
    throw new Error('An authenticated shared-resource viewer is required.');
  return db.transaction(async (tx) => {
    await tx.execute(sql`SET TRANSACTION READ ONLY`);
    await tx.execute(
      sql`SELECT set_config('glyph.owner_id', ${viewerId}, true),
        set_config('glyph.shared_read', 'true', true)`,
    );
    return work(tx);
  });
}
