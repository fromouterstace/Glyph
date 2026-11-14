import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { and, eq, isNull, sql } from 'drizzle-orm';
import {
  glyphMessages,
  glyphMessageThreads,
  type GlyphMessage,
} from '@workspace/db';
import { withOwnerTransaction } from './owner-database';
import { requireMailboxOwner, userGmailRequest, newToken } from './gmail';
import { replyEnvelope, replySubject } from './web-reply-headers';
import { storeConversationHeaders } from './conversation-storage';
import { conversationEvidence } from './conversation-evidence';

const gmailMetadata = z.object({
  id: z.string(),
  threadId: z.string().trim().min(1).max(200),
  payload: z.object({
    headers: z.array(z.object({ name: z.string(), value: z.string() })),
  }),
});

export class WebReplyError extends Error {
  constructor(
    public status: 404 | 409 | 502,
    message: string,
  ) {
    super(message);
  }
}

async function ownedMessage(ownerId: string, id: string) {
  return withOwnerTransaction(ownerId, async (db) => {
    const [row] = await db
      .select()
      .from(glyphMessages)
      .where(
        and(
          eq(glyphMessages.id, id),
          eq(glyphMessages.ownerId, ownerId),
          isNull(glyphMessages.archivedAt),
        ),
      );
    if (!row) throw new WebReplyError(404, 'Email not found.');
    return row;
  });
}

async function gmailHeaders(ownerId: string, message: GlyphMessage) {
  if (!message.gmailId || message.status !== 'sent')
    throw new WebReplyError(
      409,
      'Only confirmed Gmail messages can be replied to.',
    );
  const query = new URLSearchParams({ format: 'metadata' });
  for (const name of [
    'Message-ID',
    'In-Reply-To',
    'References',
    'From',
    'Reply-To',
    'To',
    'Cc',
  ])
    query.append('metadataHeaders', name);
  const response = await userGmailRequest(
    ownerId,
    `/messages/${encodeURIComponent(message.gmailId)}?${query}`,
  );
  if (!response.ok)
    throw new WebReplyError(
      502,
      'Gmail could not load the original message. Retry without sending.',
    );
  const parsed = gmailMetadata.safeParse(
    await response.json().catch(() => null),
  );
  if (!parsed.success || parsed.data.id !== message.gmailId)
    throw new WebReplyError(
      502,
      'Gmail returned incomplete or mismatched reply metadata.',
    );
  return {
    headers: parsed.data.payload.headers,
    threadId: parsed.data.threadId,
  };
}

export async function createWebReply(
  ownerId: string,
  id: string,
  replyAll: boolean,
) {
  const parent = await ownedMessage(ownerId, id);
  const mailbox = await requireMailboxOwner(ownerId);
  const { headers } = await gmailHeaders(ownerId, parent);
  let envelope;
  let subject;
  try {
    envelope = replyEnvelope(headers, mailbox.email, replyAll);
    subject = replySubject(parent.subject);
  } catch (error) {
    throw new WebReplyError(409, (error as Error).message);
  }
  await storeConversationHeaders(ownerId, id, headers);
  const draftId = randomUUID();
  await withOwnerTransaction(ownerId, async (tx) => {
    const [parentThread] = await tx
      .select()
      .from(glyphMessageThreads)
      .where(eq(glyphMessageThreads.messageId, parent.id));
    await tx.insert(glyphMessages).values({
      id: draftId,
      ownerId,
      recipientEmail: envelope.toEmails[0],
      recipientName: '',
      subject,
      body: '',
      toEmails: envelope.toEmails,
      ccEmails: envelope.ccEmails,
      bccEmails: [],
      trackOpens: parent.trackOpens,
      trackClicks: parent.trackClicks,
      pixelToken: newToken(),
      rfcMessageId: `${draftId}@glyph.mail`,
    });
    await tx.insert(glyphMessageThreads).values({
      messageId: draftId,
      conversationId: parentThread?.conversationId ?? parent.id,
      referenceIds: envelope.referenceIds,
      senderEmail: mailbox.email,
    });
  });
  return draftId;
}

/** Persisted draft metadata survives edits, reloads and interrupted-send recovery. */
export async function webReplyContext(ownerId: string, messageId: string) {
  const context = await withOwnerTransaction(ownerId, async (db) => {
    await ownedMessage(ownerId, messageId);
    const [thread] = await db
      .select()
      .from(glyphMessageThreads)
      .where(eq(glyphMessageThreads.messageId, messageId));
    const references = thread?.referenceIds ?? [];
    if (!references.length) return undefined;
    const parentId = references.at(-1)!;
    const [parent] = await db
      .select()
      .from(glyphMessages)
      .where(
        and(
          eq(glyphMessages.ownerId, ownerId),
          isNull(glyphMessages.archivedAt),
          sql`trim(both '<>' from ${glyphMessages.rfcMessageId}) = ${parentId}`,
        ),
      );
    if (!parent)
      throw new WebReplyError(
        409,
        'The original message is unavailable. This reply was not sent.',
      );
    return { parent, parentId, references };
  });
  if (!context) return undefined;
  const { parent, parentId, references } = context;
  const { threadId, headers } = await gmailHeaders(ownerId, parent);
  if (conversationEvidence(headers).rfcMessageId !== parentId)
    throw new WebReplyError(
      409,
      'The original Gmail reference changed. This reply was not sent.',
    );
  return { threadId, inReplyTo: parentId, references };
}
