import { createHash, randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { db, glyphNativeSyncStates } from '@workspace/db';
import type { MailboxContext } from './gmail-mailbox-types';

const leaseDurationMs = 30_000;

export type NativeSyncLease = {
  pageToken: string | null;
  leaseToken: string;
};

function mailboxIdentityHash(mailbox: MailboxContext) {
  return createHash('sha256').update(mailbox.identity).digest('hex');
}

export async function acquireNativeSyncLease(
  ownerId: string,
  mailbox: MailboxContext,
  queryAfter: string,
): Promise<NativeSyncLease | null> {
  const now = new Date();
  const leaseToken = randomUUID();
  const identityHash = mailboxIdentityHash(mailbox);

  return db.transaction(async (tx) => {
    await tx
      .insert(glyphNativeSyncStates)
      .values({
        ownerId,
        mailboxIdentityHash: identityHash,
        queryAfter,
        updatedAt: now,
      })
      .onConflictDoNothing();

    const [state] = await tx
      .select()
      .from(glyphNativeSyncStates)
      .where(eq(glyphNativeSyncStates.ownerId, ownerId))
      .for('update');
    if (!state) return null;

    const resetCursor =
      state.mailboxIdentityHash !== identityHash ||
      state.queryAfter !== queryAfter;
    if (
      !resetCursor &&
      state.leaseUntil &&
      state.leaseUntil.getTime() > now.getTime()
    )
      return null;

    const pageToken = resetCursor ? null : state.pageToken;
    await tx
      .update(glyphNativeSyncStates)
      .set({
        mailboxIdentityHash: identityHash,
        queryAfter,
        pageToken,
        leaseToken,
        leaseUntil: new Date(now.getTime() + leaseDurationMs),
        updatedAt: now,
      })
      .where(eq(glyphNativeSyncStates.ownerId, ownerId));

    return { pageToken, leaseToken };
  });
}

export async function advanceNativeSyncPage(
  ownerId: string,
  leaseToken: string,
  nextPageToken: string | null,
) {
  const [updated] = await db
    .update(glyphNativeSyncStates)
    .set({
      pageToken: nextPageToken,
      leaseToken: null,
      leaseUntil: null,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(glyphNativeSyncStates.ownerId, ownerId),
        eq(glyphNativeSyncStates.leaseToken, leaseToken),
      ),
    )
    .returning({ ownerId: glyphNativeSyncStates.ownerId });
  return Boolean(updated);
}

export async function releaseNativeSyncLease(
  ownerId: string,
  leaseToken: string,
) {
  await db
    .update(glyphNativeSyncStates)
    .set({
      leaseToken: null,
      leaseUntil: null,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(glyphNativeSyncStates.ownerId, ownerId),
        eq(glyphNativeSyncStates.leaseToken, leaseToken),
      ),
    );
}
