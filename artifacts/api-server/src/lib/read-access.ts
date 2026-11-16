import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { and, desc, eq, gt, isNull, sql } from 'drizzle-orm';
import { db, glyphReadAccess } from '@workspace/db';
import { withOwnerTransaction } from './owner-database';

const digest = (token: string) =>
  createHash('sha256').update(token).digest('hex');
export const readGrant = (row: typeof glyphReadAccess.$inferSelect) => ({
  id: row.id,
  label: row.label,
  scope: 'sales:read' as const,
  createdAt: row.createdAt.toISOString(),
  expiresAt: row.expiresAt.toISOString(),
  revokedAt: row.revokedAt?.toISOString() ?? null,
});
export async function listReadAccess(ownerId: string) {
  return withOwnerTransaction(ownerId, async (tx) =>
    (
      await tx
        .select()
        .from(glyphReadAccess)
        .where(eq(glyphReadAccess.ownerId, ownerId))
        .orderBy(
          sql`case when ${glyphReadAccess.revokedAt} is null and ${glyphReadAccess.expiresAt} > ${new Date(Date.now())} then 0 else 1 end`,
          desc(glyphReadAccess.createdAt),
          glyphReadAccess.id,
        )
        .limit(100)
    ).map(readGrant),
  );
}
export async function createReadAccess(ownerId: string, label: string) {
  return withOwnerTransaction(ownerId, async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`read-access:${ownerId}`}))`,
    );
    const active = await tx
      .select({ id: glyphReadAccess.id })
      .from(glyphReadAccess)
      .where(
        and(
          eq(glyphReadAccess.ownerId, ownerId),
          isNull(glyphReadAccess.revokedAt),
          gt(glyphReadAccess.expiresAt, new Date(Date.now())),
        ),
      )
      .limit(5);
    if (active.length >= 5) return null;
    const token = `glyph_ro_${randomBytes(32).toString('hex')}`;
    const [row] = await tx
      .insert(glyphReadAccess)
      .values({
        id: randomUUID(),
        ownerId,
        label,
        tokenHash: digest(token),
        createdAt: new Date(Date.now()),
        expiresAt: new Date(Date.now() + 30 * 86_400_000),
      })
      .returning();
    return { grant: readGrant(row), token };
  });
}
export async function revokeReadAccess(ownerId: string, id: string) {
  return withOwnerTransaction(ownerId, async (tx) => {
    const [row] = await tx
      .update(glyphReadAccess)
      .set({
        revokedAt: sql`coalesce(${glyphReadAccess.revokedAt}, ${new Date(Date.now())})`,
      })
      .where(
        and(eq(glyphReadAccess.ownerId, ownerId), eq(glyphReadAccess.id, id)),
      )
      .returning();
    return row ? readGrant(row) : null;
  });
}

// Reviewed capability boundary: the owner is unknown until a random credential's
// digest matches an unexpired, unrevoked grant. No caller-supplied owner is used.
// Do not cache successful authorization: revocation must affect new requests.
export async function authenticateReadAccess(
  authorization: string | undefined,
) {
  if (!authorization || !/^Bearer glyph_ro_[a-f0-9]{64}$/i.test(authorization))
    return null;
  const token = authorization.slice(7);
  const [row] = await db
    .select()
    .from(glyphReadAccess)
    .where(
      and(
        eq(glyphReadAccess.tokenHash, digest(token)),
        isNull(glyphReadAccess.revokedAt),
        gt(glyphReadAccess.expiresAt, new Date(Date.now())),
      ),
    )
    .limit(1);
  return row ?? null;
}
