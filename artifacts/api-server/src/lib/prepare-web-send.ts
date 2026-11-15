import { randomUUID } from 'node:crypto';
import type { GlyphMessage } from '@workspace/db';
import { extractUrls, mimeMessage, newToken } from './gmail';
import { richLinkUrls } from './email-html';
import { trackedEmailHtml } from './email-content';
import { readAttachment } from './attachments';
import { webReplyContext } from './web-replies';
import { validateAttachmentTotal } from './composer-policy';

/** Resolve all local/provider dependencies before claiming or submitting a send. */
export async function prepareWebSend(
  message: GlyphMessage,
  from: string,
  base: string,
) {
  const urls = [
    ...new Set([
      ...extractUrls(message.body),
      ...richLinkUrls(message.bodyHtml),
    ]),
  ].slice(0, 100);
  const links = message.trackClicks
    ? urls.map((url) => ({
        id: randomUUID(),
        messageId: message.id,
        url,
        token: newToken(),
      }))
    : [];
  const attachments = [];
  for (const file of message.attachments)
    attachments.push(await readAttachment(message.ownerId, file.id));
  // Reconstruction may change size. Enforce the limit on actual outgoing bytes.
  validateAttachmentTotal(
    attachments.map((file, index) => ({
      id: String(index),
      size: file.content.length,
    })),
  );
  const reply = await webReplyContext(message.ownerId, message.id);
  const raw = mimeMessage({
    from,
    to: message.recipientEmail,
    toEmails: message.toEmails,
    ccEmails: message.ccEmails,
    bccEmails: message.bccEmails,
    subject: message.subject,
    body: message.body,
    html: trackedEmailHtml(message, base, links),
    attachments,
    rfcMessageId: message.rfcMessageId,
    inReplyTo: reply?.inReplyTo,
    references: reply?.references,
  });
  return {
    links,
    payload: { raw, ...(reply ? { threadId: reply.threadId } : {}) },
  };
}
