import { randomUUID } from 'node:crypto';
import { and, eq, isNull, or, sql } from 'drizzle-orm';
import { glyphContacts, glyphMessages } from '@workspace/db';
import { withOwnerTransaction } from './owner-database';
import { newToken, type MailboxContext } from './gmail';
import { parseLabelMessage, type LabelMessage } from './gmail-label-parser';
import { storeConversationHeadersInTransaction } from './conversation-storage';

export async function storeLabelMessage(
  ownerId: string,
  mailbox: MailboxContext,
  message: LabelMessage,
) {
  const parsed = parseLabelMessage(message, mailbox.email);
  let messageId = '';
  await withOwnerTransaction(ownerId, async (tx) => {
    // Serialize import deduplication for this owner, including concurrent instances.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`label-import:${ownerId}`}))`,
    );
    const [existing] = await tx
      .select({ id: glyphMessages.id })
      .from(glyphMessages)
      .where(
        and(
          eq(glyphMessages.ownerId, ownerId),
          or(
            eq(glyphMessages.gmailId, message.id),
            eq(glyphMessages.rfcMessageId, parsed.values.rfcMessageId),
          ),
        ),
      )
      .limit(1);
    messageId = existing?.id ?? randomUUID();
    if (!existing)
      await tx
        .insert(glyphMessages)
        .values({
          ...parsed.values,
          id: messageId,
          ownerId,
          gmailId: message.id,
          pixelToken: newToken(),
          deliverySource: 'import',
          nativeComposeKey: `label-import:${mailbox.email}:${message.id}`,
          status: 'sent',
          trackOpens: false,
          trackClicks: false,
          attachments: [],
        })
        .onConflictDoNothing({
          target: [glyphMessages.ownerId, glyphMessages.nativeComposeKey],
        });
    if (existing && parsed.values.bodyHtml !== null)
      await tx
        .update(glyphMessages)
        .set({ bodyHtml: parsed.values.bodyHtml })
        .where(
          and(
            eq(glyphMessages.id, existing.id),
            eq(glyphMessages.ownerId, ownerId),
            eq(glyphMessages.deliverySource, 'import'),
            isNull(glyphMessages.bodyHtml),
          ),
        );
    if (parsed.contacts.length)
      await tx
        .insert(glyphContacts)
        .values(
          parsed.contacts.map((contact) => ({
            ...contact,
            id: randomUUID(),
            ownerId,
          })),
        )
        .onConflictDoUpdate({
          target: [glyphContacts.ownerId, glyphContacts.email],
          // Enrich missing names, but never overwrite an existing contact's identity.
          set: {
            firstName: sql`case when ${glyphContacts.firstName} = '' then excluded.first_name else ${glyphContacts.firstName} end`,
            lastName: sql`case when ${glyphContacts.lastName} = '' then excluded.last_name else ${glyphContacts.lastName} end`,
          },
        });
    await storeConversationHeadersInTransaction(
      tx,
      ownerId,
      messageId,
      message.payload?.headers ?? [],
    );
  });
}
