import { and, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { glyphMessages, glyphMessageThreads } from '@workspace/db';
import { withOwnerTransaction, type OwnerTransaction } from './owner-database';
import { conversationEvidence } from './conversation-evidence';
import type { MessageHeaders } from './reply-matching';

type Transaction = OwnerTransaction;

/** Caller must supply headers obtained through this owner's Gmail transport. */
export async function storeConversationHeaders(
  ownerId: string,
  messageId: string,
  headers: MessageHeaders,
) {
  return withOwnerTransaction(ownerId, (tx) =>
    storeConversationHeadersInTransaction(tx, ownerId, messageId, headers),
  );
}

/** Link mailbox-sourced headers inside the caller's owner-scoped transaction. */
export async function storeConversationHeadersInTransaction(
  tx: Transaction,
  ownerId: string,
  messageId: string,
  headers: MessageHeaders,
) {
  const evidence = conversationEvidence(headers);
  if (!evidence.rfcMessageId) return;
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtext(${`conversation:${ownerId}`}))`,
  );
  const [message] = await tx
    .select()
    .from(glyphMessages)
    .where(
      and(
        eq(glyphMessages.id, messageId),
        eq(glyphMessages.ownerId, ownerId),
        eq(glyphMessages.status, 'sent'),
        isNull(glyphMessages.archivedAt),
      ),
    )
    .limit(1);
  if (!message) return;
  // Only actual messages owned by this user can bridge conversations.
  const related = await tx
    .select({
      id: glyphMessages.id,
      conversationId: glyphMessageThreads.conversationId,
    })
    .from(glyphMessages)
    .leftJoin(
      glyphMessageThreads,
      eq(glyphMessageThreads.messageId, glyphMessages.id),
    )
    .where(
      and(
        eq(glyphMessages.ownerId, ownerId),
        eq(glyphMessages.status, 'sent'),
        isNull(glyphMessages.archivedAt),
        or(
          eq(glyphMessages.id, messageId),
          inArray(
            sql<string>`trim(both '<>' from ${glyphMessages.rfcMessageId})`,
            evidence.referenceIds,
          ),
          sql`${evidence.rfcMessageId} = any(${glyphMessageThreads.referenceIds})`,
        ),
      ),
    );
  const ids = [
    ...new Set(related.map((row) => row.conversationId ?? row.id)),
  ].sort();
  const conversationId = ids[0] ?? messageId;
  for (const row of related)
    await tx
      .insert(glyphMessageThreads)
      .values({
        messageId: row.id,
        conversationId,
      })
      .onConflictDoNothing();
  await tx
    .update(glyphMessageThreads)
    .set({ conversationId })
    .where(
      and(
        inArray(
          glyphMessageThreads.messageId,
          tx
            .select({ id: glyphMessages.id })
            .from(glyphMessages)
            .where(eq(glyphMessages.ownerId, ownerId)),
        ),
        inArray(glyphMessageThreads.conversationId, ids),
      ),
    );
  await tx
    .update(glyphMessages)
    .set({ rfcMessageId: `<${evidence.rfcMessageId}>` })
    .where(
      and(eq(glyphMessages.id, messageId), eq(glyphMessages.ownerId, ownerId)),
    );
  await tx
    .update(glyphMessageThreads)
    .set({
      referenceIds: evidence.referenceIds,
      senderEmail: evidence.senderEmail,
      conversationId,
      headersChecked: true,
    })
    .where(
      and(
        eq(glyphMessageThreads.messageId, messageId),
        inArray(
          glyphMessageThreads.messageId,
          tx
            .select({ id: glyphMessages.id })
            .from(glyphMessages)
            .where(eq(glyphMessages.ownerId, ownerId)),
        ),
      ),
    );
}
