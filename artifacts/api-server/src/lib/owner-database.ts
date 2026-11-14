import { AsyncLocalStorage } from 'node:async_hooks';
import { sql } from 'drizzle-orm';
import { db } from '@workspace/db';

export type OwnerTransaction = Parameters<
  Parameters<typeof db.transaction>[0]
>[0];
type OwnerDatabase = Pick<typeof db, 'transaction'>;
type OwnerScope = { ownerId: string; transaction: OwnerTransaction };

// Database-only units of work: do not hold this transaction across provider
// requests, response streaming or waiting for a browser to finish a request.
export function createOwnerTransactionRunner(database: OwnerDatabase) {
  const scopes = new AsyncLocalStorage<OwnerScope>();
  return async function run<T>(
    ownerId: string,
    work: (transaction: OwnerTransaction) => Promise<T>,
  ): Promise<T> {
    if (
      typeof ownerId !== 'string' ||
      ownerId.length === 0 ||
      ownerId.length > 255 ||
      ownerId.trim() !== ownerId ||
      [...ownerId].some(
        (character) =>
          character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
      )
    )
      throw new Error('A valid trusted database owner is required.');
    const scope = scopes.getStore();
    if (scope && scope.ownerId !== ownerId)
      throw new Error('A database transaction cannot switch owners.');
    const source = scope?.transaction ?? database;
    return source.transaction(async (transaction) => {
      const previous = await transaction.execute<{ owner: string | null }>(
        sql`SELECT current_setting('glyph.owner_id', true) AS owner`,
      );
      const previousOwner = previous.rows[0].owner ?? '';
      if (previousOwner && previousOwner !== ownerId)
        throw new Error('A database transaction cannot switch owners.');
      await transaction.execute(
        sql`SELECT set_config('glyph.owner_id', ${ownerId}, true)`,
      );
      const result = await scopes.run({ ownerId, transaction }, () =>
        work(transaction),
      );
      // RELEASE SAVEPOINT does not undo SET LOCAL. Restore on success;
      // Drizzle's rollback restores the previous setting on work failure.
      await transaction.execute(
        sql`SELECT set_config('glyph.owner_id', ${previousOwner}, true)`,
      );
      return result;
    });
  };
}

// Callers must derive the owner from validated authentication or a separately
// verified server-side capability, never request headers/body owner fields.
export const withOwnerTransaction = createOwnerTransactionRunner(db);
