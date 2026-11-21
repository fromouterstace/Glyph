import { and, desc, eq, isNotNull, isNull, or } from 'drizzle-orm';
import { db, glyphMessages, glyphMessageThreads } from '@workspace/db';
import { requireMailboxOwner, userGmailRequest } from './gmail';
import { storeConversationHeaders } from './conversation-storage';
import type { ReplyCandidate } from './reply-matching';

/** Incrementally recover evidence for pre-existing records, within Gmail read budgets. */
export async function syncConversationHeaders(
  ownerId: string,
  canContinue = () => true,
) {
  const mailbox = await requireMailboxOwner(ownerId);
  const rows = await db
    .select({ id: glyphMessages.id, gmailId: glyphMessages.gmailId })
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
        isNotNull(glyphMessages.gmailId),
        or(
          isNull(glyphMessageThreads.messageId),
          eq(glyphMessageThreads.headersChecked, false),
        ),
      ),
    )
    .orderBy(desc(glyphMessages.sentAt), desc(glyphMessages.id))
    .limit(10);
  let checked = 0;
  for (const row of rows) {
    if (!canContinue()) break;
    const query = new URLSearchParams({ format: 'metadata' });
    for (const name of ['Message-ID', 'In-Reply-To', 'References', 'From'])
      query.append('metadataHeaders', name);
    const response = await userGmailRequest(
      ownerId,
      `/messages/${encodeURIComponent(row.gmailId!)}?${query}`,
      {},
      mailbox.identity,
      2_000,
    );
    if (!response.ok)
      throw new Error(
        `Conversation header sync failed (${response.status}). Retry sync.`,
      );
    const candidate = (await response.json()) as ReplyCandidate;
    if (candidate.id !== row.gmailId)
      throw new Error(
        'Conversation header identity did not match the requested Gmail message.',
      );
    await storeConversationHeaders(
      ownerId,
      row.id,
      candidate.payload?.headers ?? [],
    );
    checked++;
  }
  return { checked, mayHaveMore: checked < rows.length || rows.length === 10 };
}
