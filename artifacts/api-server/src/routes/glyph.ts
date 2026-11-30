import { Router, type Request, type Response } from 'express';
import { submitClaimedWebSend } from '../lib/web-send-submission';
import { getAuth } from '@clerk/express';
import { and, count, eq, inArray, isNull } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import {
  glyphMessages,
  glyphLinks,
  glyphEvents,
  glyphSettings,
  glyphDeliveries,
} from '@workspace/db';
import { withOwnerTransaction } from '../lib/owner-database';
import {
  CreateMessageBody,
  UpdateMessageBody,
  UpdateSettingsBody,
  ListMessagesQueryParams,
  ListMessagesResponse,
  ListActivityQueryParams,
  GetMessageResponse,
  GetMessageConversationParams,
  GetMessageConversationResponse,
  GetOverviewResponse,
  ListActivityResponse,
  ListMessageEventsParams,
  ListMessageEventsResponse,
  CreateMessageResponse,
  UpdateMessageResponse,
  SendMessageResponse,
  GetSettingsResponse,
  UpdateSettingsResponse,
  GetConnectionResponse,
  CreateReplyDraftParams,
  CreateReplyDraftBody,
  CreateReplyDraftResponse,
} from '@workspace/api-zod';
import { defaultSettings } from '../lib/glyph-data';
import { publicMessage } from '../lib/message-presentation';
import {
  getOwnerOverview,
  listMessageEvents,
  listOwnerActivity,
  listOwnerMessages,
  messageLinkClickCounts,
  messageSignalSummary,
} from '../lib/glyph-queries';
import {
  findSentMessage,
  userMailboxEmail,
  newToken,
  ownsMailbox,
  safeMailboxOwnership,
} from '../lib/gmail';
import {
  getTrustedRequestOrigin,
  isSameTrustedOrigin,
} from '../middlewares/clerkProxyMiddleware';
import { webRecipients } from '../lib/web-recipients';
import { messageHtml } from '../lib/email-html';
import {
  attachmentMetadata,
  withComposerLock,
  syncMessageAttachmentLinks,
} from '../lib/attachments';
import glyphAttachmentsRouter from './glyph-attachments';
import glyphNativeRouter from './glyph-native';
import glyphContactsRouter from './glyph-contacts';
import glyphCompaniesRouter from './glyph-companies';
import glyphCompanyResearchRouter from './glyph-company-research';
import glyphSdrRouter from './glyph-sdr';
import glyphSdrOutreachRouter from './glyph-sdr-outreach';
import { resolveTrackingOrigin } from '../lib/tracking-origin';
import { logSafeError } from '../lib/logger';
import { operationTiming } from '../lib/operation-timing';
import {
  conversationIdentity,
  getConversationMessages,
} from '../lib/conversation-queries';
import {
  claimDraftForSend,
  confirmSentMessage,
} from '../lib/message-lifecycle';
import { createWebReply, WebReplyError } from '../lib/web-replies';
import { prepareWebSend } from '../lib/prepare-web-send';

const router = Router();
const userId = (req: Request) => getAuth(req).userId;
async function settingsFor(ownerId: string | null) {
  if (!ownerId) return { ...defaultSettings, readOnly: true };
  return withOwnerTransaction(ownerId, async (db) => {
    const [row] = await db
      .select()
      .from(glyphSettings)
      .where(eq(glyphSettings.ownerId, ownerId));
    const counts = await db
      .select({ status: glyphDeliveries.status, count: count() })
      .from(glyphDeliveries)
      .where(eq(glyphDeliveries.ownerId, ownerId))
      .groupBy(glyphDeliveries.status);
    const total = (status: string) =>
      counts.find((c) => c.status === status)?.count ?? 0;
    const emailAlertStatus = `${total('pending')} queued · ${total('sent')} confirmed sent · ${total('sending') + total('uncertain')} awaiting confirmation. Unconfirmed sends are checked in Gmail Sent and never automatically resent.`;
    return { ...(row ?? defaultSettings), emailAlertStatus, readOnly: false };
  });
}
const ownMessage = async (ownerId: string, id: string) => {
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
    return row;
  });
};
const responseMessage = async (id: string, ownerId: string) => {
  const m = await ownMessage(ownerId, id);
  if (!m) throw new Error('Message not found');
  return {
    ...publicMessage(m, await messageSignalSummary(ownerId, id)),
    ...(await conversationIdentity(ownerId, id)),
  };
};

async function checkWriteMailbox(req: Request, ownerId: string) {
  // Company research has separate explicit consent and never touches a mailbox.
  if (
    (req.method === 'POST' && /^\/sdr\/runs\/?$/.test(req.path)) ||
    /^\/sdr\/automation\/?$/.test(req.path) ||
    /^\/sdr\/drafts\/[^/]+(?:\/(?:retry|preview|approve))?\/?$/.test(
      req.path,
    ) ||
    (req.method === 'POST' && /^\/companies\/?$/.test(req.path)) ||
    /^\/companies\/[^/]+\/research(?:\/monitoring)?\/?$/.test(req.path)
  )
    return true;
  if (req.method !== 'POST' || !/^\/native\/sync\/?$/.test(req.path))
    return safeMailboxOwnership(ownerId);
  const timing = operationTiming('native_sync_ownership', (fields) =>
    req.log.info(fields, 'Mailbox sync ownership timing'),
  );
  let owned = false;
  try {
    owned = await timing.measure('mailbox', () =>
      safeMailboxOwnership(ownerId),
    );
    return owned;
  } finally {
    timing.finish(owned);
  }
}

router.use('/glyph', async (req, res, next): Promise<void> => {
  res.set('Cache-Control', 'private, no-store');
  if (req.method === 'OPTIONS') {
    next();
    return;
  }
  const ownerId = userId(req);
  if (!ownerId) {
    res.status(401).json({
      error: 'Sign in to view and change your account data.',
    });
    return;
  }
  if (['GET', 'HEAD'].includes(req.method)) {
    next();
    return;
  }
  const sameOrigin = isSameTrustedOrigin(
    req.get('origin'),
    getTrustedRequestOrigin(req),
  );
  if (!sameOrigin) {
    res
      .status(403)
      .json({ error: 'A same-origin browser request is required.' });
    return;
  }
  if (!(await checkWriteMailbox(req, ownerId))) {
    res.status(403).json({
      error:
        'Connect your Gmail account from the Gmail page before changing mailbox data.',
    });
    return;
  }
  next();
});

router.get('/glyph/overview', async (req, res): Promise<void> => {
  res.json(GetOverviewResponse.parse(await getOwnerOverview(userId(req)!)));
});
router.use(glyphAttachmentsRouter);
router.get('/glyph/messages', async (req, res): Promise<void> => {
  const parsed = ListMessagesQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid filters' });
    return;
  }
  res.json(
    ListMessagesResponse.parse(
      await listOwnerMessages(userId(req)!, parsed.data),
    ),
  );
});
router.get(
  '/glyph/messages/:id/conversation/:offset',
  async (req, res): Promise<void> => {
    const parsed = GetMessageConversationParams.safeParse(req.params);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid conversation page' });
      return;
    }
    const page = await getConversationMessages(
      userId(req)!,
      parsed.data.id,
      parsed.data.offset,
    );
    if (!page) {
      res.status(404).json({ error: 'Email not found' });
      return;
    }
    res.json(GetMessageConversationResponse.parse(page));
  },
);
router.get('/glyph/messages/:id', async (req, res): Promise<void> => {
  const id = String(req.params.id);
  const ownerId = userId(req);
  const message = ownerId ? await ownMessage(ownerId, id) : undefined;
  if (!message) {
    res.status(404).json({ error: 'Email not found' });
    return;
  }
  const [summary, links, clicksByUrl, conversation] = await Promise.all([
    messageSignalSummary(ownerId!, id),
    withOwnerTransaction(ownerId!, (db) =>
      db
        .select()
        .from(glyphLinks)
        .where(and(eq(glyphLinks.messageId, id), isNull(glyphLinks.retiredAt))),
    ),
    messageLinkClickCounts(ownerId!, id),
    conversationIdentity(ownerId!, id),
  ]);
  res.json(
    GetMessageResponse.parse({
      message: { ...publicMessage(message, summary), ...conversation },
      links: links.map((l) => ({
        id: l.id,
        url: l.url,
        clicks: clicksByUrl.get(l.url) ?? 0,
      })),
    }),
  );
});
router.get(
  '/glyph/messages/:id/events/:offset',
  async (req, res): Promise<void> => {
    const parsed = ListMessageEventsParams.safeParse(req.params);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid signal-history page' });
      return;
    }
    const page = await listMessageEvents(
      userId(req)!,
      parsed.data.id,
      parsed.data.offset,
    );
    if (!page) {
      res.status(404).json({ error: 'Email not found' });
      return;
    }
    res.json(ListMessageEventsResponse.parse(page));
  },
);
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
  const ownerId = userId(req)!,
    id = String(req.params.id);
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
  const ownerId = userId(req)!,
    id = String(req.params.id);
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

async function reconcileUncertainWebSend(
  message: NonNullable<Awaited<ReturnType<typeof ownMessage>>>,
) {
  const gmailId = await findSentMessage(message.ownerId, message.rfcMessageId);
  if (!gmailId) return false;
  await confirmSentMessage(message, {
    gmailId,
    sentAt: message.sentAt ?? new Date(),
    source: 'Gmail — verified in Sent',
    expectedStatuses: ['sending', 'uncertain'],
  });
  return true;
}

async function prepareDraftSend(
  message: NonNullable<Awaited<ReturnType<typeof ownMessage>>>,
  from: string,
  req: Request,
  res: Response,
) {
  if (!message.subject.trim() || !message.body.trim()) {
    res
      .status(400)
      .json({ error: 'Add a subject and reply body before sending.' });
    return null;
  }
  const base = await draftTrackingBase(message.ownerId, req, res);
  if (!base) return null;
  try {
    return await prepareWebSend(message, from, base);
  } catch (error) {
    if (!(error instanceof WebReplyError)) throw error;
    res.status(error.status).json({ error: error.message });
    return null;
  }
}

async function draftTrackingBase(ownerId: string, req: Request, res: Response) {
  const settings = await settingsFor(ownerId);
  try {
    return resolveTrackingOrigin(
      req.get('origin'),
      settings.trackingBaseUrl,
      'web',
    );
  } catch (error) {
    res.status(409).json({ error: (error as Error).message });
    return null;
  }
}

router.post('/glyph/messages/:id/send', async (req, res): Promise<void> => {
  const ownerId = userId(req)!,
    id = String(req.params.id);
  const message = await ownMessage(ownerId, id);
  if (!message) {
    res.status(404).json({ error: 'Email not found' });
    return;
  }
  if (message.deliverySource === 'gmail') {
    res.status(409).json({
      error:
        "Use Gmail's own Send button for this email. Glyph never sends native drafts through the API.",
    });
    return;
  }
  if (message.status === 'sent') {
    res.json(SendMessageResponse.parse(await responseMessage(id, ownerId)));
    return;
  }
  if (['sending', 'uncertain'].includes(message.status)) {
    if (!(await reconcileUncertainWebSend(message))) {
      res.status(409).json({
        error:
          'Gmail send status is still uncertain. Check Gmail Sent before sending a new email. Glyph will not retry automatically.',
      });
      return;
    }
    res.json(SendMessageResponse.parse(await responseMessage(id, ownerId)));
    return;
  }
  if (message.status !== 'draft') {
    res
      .status(409)
      .json({ error: 'Edit and save this draft before trying again.' });
    return;
  }
  const from = await userMailboxEmail(ownerId);
  const prepared = await prepareDraftSend(message, from, req, res);
  if (!prepared) return;
  const claimed = await claimDraftForSend(message, prepared.links);
  if (!claimed) {
    res.status(409).json({
      error:
        'This draft changed or is already sending. Review it before sending again.',
    });
    return;
  }
  const result = await submitClaimedWebSend(message, prepared.payload);
  if (!result.ok) {
    res.status(502).json({ error: result.error });
    return;
  }
  res.json(SendMessageResponse.parse(await responseMessage(id, ownerId)));
});

router.get('/glyph/activity', async (req, res): Promise<void> => {
  const parsed = ListActivityQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid activity filters' });
    return;
  }
  res.json(
    ListActivityResponse.parse(
      await listOwnerActivity(userId(req)!, parsed.data),
    ),
  );
});
router.post('/glyph/activity/read', async (req, res): Promise<void> => {
  const ownerId = userId(req)!;
  await withOwnerTransaction(ownerId, (db) =>
    db
      .update(glyphEvents)
      .set({ read: true })
      .where(
        inArray(
          glyphEvents.messageId,
          db
            .select({ id: glyphMessages.id })
            .from(glyphMessages)
            .where(eq(glyphMessages.ownerId, ownerId)),
        ),
      ),
  );
  res.json({ ok: true });
});
router.get('/glyph/settings', async (req, res): Promise<void> => {
  res.json(GetSettingsResponse.parse(await settingsFor(userId(req))));
});
router.patch('/glyph/settings', async (req, res): Promise<void> => {
  const parsed = UpdateSettingsBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid preferences' });
    return;
  }
  let origin = parsed.data.trackingBaseUrl.trim();
  if (origin) {
    try {
      origin = resolveTrackingOrigin(req.get('origin'), origin);
    } catch (error) {
      res.status(400).json({
        error: (error as Error).message,
      });
      return;
    }
  }
  const ownerId = userId(req)!;
  const mailbox = await userMailboxEmail(ownerId);
  await withOwnerTransaction(ownerId, async (tx) => {
    await tx.insert(glyphSettings).values({ ownerId }).onConflictDoNothing();
    const [previous] = await tx
      .select()
      .from(glyphSettings)
      .where(eq(glyphSettings.ownerId, ownerId))
      .for('update');
    const emailAlerts = parsed.data.emailAlerts ?? previous.emailAlerts;
    const renewed =
      emailAlerts &&
      (!previous.emailAlerts || previous.alertMailbox !== mailbox);
    await tx
      .update(glyphSettings)
      .set({
        ...parsed.data,
        trackingBaseUrl: origin,
        emailAlerts,
        emailAlertsSince: emailAlerts
          ? renewed
            ? new Date()
            : previous.emailAlertsSince
          : null,
        alertMailbox: emailAlerts ? mailbox : null,
      })
      .where(eq(glyphSettings.ownerId, ownerId));
  });
  res.json(UpdateSettingsResponse.parse(await settingsFor(ownerId)));
});
router.get('/glyph/connection', async (req, res): Promise<void> => {
  const ownerId = userId(req);
  if (!ownerId) {
    res.json(
      GetConnectionResponse.parse({
        connected: false,
        authorized: false,
        email: null,
        message: 'Sign in to connect your own Gmail account.',
      }),
    );
    return;
  }
  try {
    const authorized = await ownsMailbox(ownerId);
    res.json(
      GetConnectionResponse.parse({
        connected: authorized,
        authorized,
        email: authorized ? await userMailboxEmail(ownerId) : null,
        message: authorized
          ? 'Gmail connected. Ready to send tracked emails.'
          : 'Connect or reconnect your Gmail account on the Gmail page.',
      }),
    );
  } catch (err) {
    logSafeError(req.log, err, 'Gmail connection check failed', 'warn');
    res.json(
      GetConnectionResponse.parse({
        connected: false,
        authorized: false,
        email: null,
        message:
          'Gmail is unavailable. Connect or reconnect your account on the Gmail page.',
      }),
    );
  }
});
// These children require the authenticated/same-origin/mailbox boundary above.
// Nest them here rather than relying on the order of sibling router mounts.
router.use(glyphNativeRouter);
router.use(glyphContactsRouter);
router.use(glyphCompaniesRouter);
router.use(glyphCompanyResearchRouter);
router.use(glyphSdrRouter);
router.use(glyphSdrOutreachRouter);

export default router;
