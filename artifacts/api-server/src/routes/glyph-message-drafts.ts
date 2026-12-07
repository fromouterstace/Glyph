import { and, eq, inArray, isNull } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { glyphMessages } from '@workspace/db';
import {
  CreateMessageBody,
  CreateMessageResponse,
  CreateReplyDraftBody,
  CreateReplyDraftParams,
  CreateReplyDraftResponse,
  UpdateMessageBody,
  UpdateMessageResponse,
} from '@workspace/api-zod';
import { withOwnerTransaction } from '../lib/owner-database';
import { conversationIdentity } from '../lib/conversation-queries';
import {
  attachmentMetadata,
  syncMessageAttachmentLinks,
  withComposerLock,
} from '../lib/attachments';
import { messageHtml } from '../lib/email-html';
import { newToken } from '../lib/gmail';
import { ownMessage, responseMessage } from '../lib/glyph-message-view';
import { createWebReply, WebReplyError } from '../lib/web-replies';
import { webRecipients } from '../lib/web-recipients';
import { userId } from './glyph-route-context';

const router = Router();

router.post('/glyph/messages/:id/reply', async (req, res): Promise<void> => {
  const params = CreateReplyDraftParams.safeParse(req.params);
  const input = CreateReplyDraftBody.safeParse(req.body);
  if (!params.success || !input.success) {
    res
      .status(400)
      .json({ error: 'Choose Reply or Reply all for a valid message.' });
    return;
  }
  const ownerId = userId(req)!;
  try {
    const id = await createWebReply(
      ownerId,
      params.data.id,
      input.data.replyAll,
    );
    res
      .status(201)
      .json(CreateReplyDraftResponse.parse(await responseMessage(id, ownerId)));
  } catch (error) {
    if (!(error instanceof WebReplyError)) throw error;
    res.status(error.status).json({ error: error.message });
  }
});

router.post('/glyph/messages', async (req, res): Promise<void> => {
  const parsed = CreateMessageBody.safeParse(req.body);
  if (!parsed.success || /[\r\n]/.test(parsed.data?.recipientEmail ?? '')) {
    res
      .status(400)
      .json({ error: 'Enter a valid recipient, subject and message.' });
    return;
  }
  const ownerId = userId(req)!;
  const id = randomUUID();
  const { attachmentIds, bodyHtml, ...fields } = parsed.data;
  const recipients = webRecipients(fields);
  await withComposerLock(ownerId, async (tx) => {
    const attachments = await attachmentMetadata(
      tx,
      ownerId,
      attachmentIds ?? [],
    );
    await tx.insert(glyphMessages).values({
      ...fields,
      ...recipients,
      bodyHtml: messageHtml(bodyHtml),
      attachments,
      recipientEmail: fields.recipientEmail.toLowerCase().trim(),
      id,
      ownerId,
      pixelToken: newToken(),
      rfcMessageId: `${id}@glyph.mail`,
    });
    await syncMessageAttachmentLinks(tx, ownerId, id, attachments);
  });
  res
    .status(201)
    .json(CreateMessageResponse.parse(await responseMessage(id, ownerId)));
});

router.patch('/glyph/messages/:id', async (req, res): Promise<void> => {
  const ownerId = userId(req)!;
  const id = String(req.params.id);
  const parsed = UpdateMessageBody.safeParse(req.body);
  if (!parsed.success || /[\r\n]/.test(parsed.data?.recipientEmail ?? '')) {
    res
      .status(400)
      .json({ error: 'Enter a valid recipient, subject and message.' });
    return;
  }
  const row = await ownMessage(ownerId, id);
  if (!row) {
    res.status(404).json({ error: 'Email not found' });
    return;
  }
  if (row.deliverySource === 'gmail') {
    res
      .status(409)
      .json({ error: 'Edit this email in Gmail, then add its glyph again.' });
    return;
  }
  if (!['draft', 'failed'].includes(row.status)) {
    res.status(409).json({ error: 'Only unsent drafts can be edited.' });
    return;
  }
  const identity = await conversationIdentity(ownerId, id);
  if (identity.isReply && parsed.data.subject !== row.subject) {
    res.status(409).json({
      error: 'Keep the reply subject unchanged to preserve the Gmail thread.',
    });
    return;
  }
  const { attachmentIds, bodyHtml, ...fields } = parsed.data;
  const recipients = webRecipients(fields, row);
  const updated = await withComposerLock(ownerId, async (tx) => {
    const attachments =
      attachmentIds === undefined
        ? undefined
        : await attachmentMetadata(tx, ownerId, attachmentIds);
    const saved = await tx
      .update(glyphMessages)
      .set({
        ...fields,
        ...recipients,
        recipientEmail: fields.recipientEmail.toLowerCase().trim(),
        bodyHtml: messageHtml(bodyHtml),
        ...(attachments === undefined ? {} : { attachments }),
        status: 'draft',
      })
      .where(
        and(
          eq(glyphMessages.id, id),
          eq(glyphMessages.ownerId, ownerId),
          isNull(glyphMessages.archivedAt),
          inArray(glyphMessages.status, ['draft', 'failed']),
        ),
      )
      .returning();
    if (saved.length && attachments !== undefined)
      await syncMessageAttachmentLinks(tx, ownerId, id, attachments);
    return saved;
  });
  if (!updated.length) {
    res.status(409).json({ error: 'This draft is already sending.' });
    return;
  }
  res.json(UpdateMessageResponse.parse(await responseMessage(id, ownerId)));
});

router.delete('/glyph/messages/:id', async (req, res): Promise<void> => {
  const ownerId = userId(req)!;
  const id = String(req.params.id);
  const archived = await withOwnerTransaction(ownerId, (db) =>
    db
      .update(glyphMessages)
      .set({ archivedAt: new Date() })
      .where(
        and(
          eq(glyphMessages.id, id),
          eq(glyphMessages.ownerId, ownerId),
          isNull(glyphMessages.archivedAt),
          eq(glyphMessages.deliverySource, 'web'),
          inArray(glyphMessages.status, ['draft', 'failed']),
        ),
      )
      .returning(),
  );
  if (!archived.length) {
    res.status(409).json({ error: 'Only unsent drafts can be archived.' });
    return;
  }
  res.status(204).end();
});

export default router;
