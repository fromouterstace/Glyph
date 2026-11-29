import { Router } from 'express';
import { getAuth } from '@clerk/express';
import { randomUUID } from 'node:crypto';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { db, glyphMessages, glyphLinks, glyphSettings } from '@workspace/db';
import {
  PrepareNativeMessageBody,
  PrepareNativeMessageResponse,
  SyncNativeMessagesResponse,
} from '@workspace/api-zod';
import { userMailboxEmail, newToken } from '../lib/gmail';
import { syncNative } from '../lib/gmail-native';
import { syncReplies } from '../lib/gmail-replies';
import { operationTiming } from '../lib/operation-timing';
import { createScanBudget } from '../lib/reply-header-scan';
import { resolveTrackingOrigin } from '../lib/tracking-origin';
import { normalizeNativeRecipients } from '../lib/native-verification';
import {
  getTrustedRequestOrigin,
  isSameTrustedOrigin,
} from '../middlewares/clerkProxyMiddleware';

const router = Router();
router.use('/glyph/native', (req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  const { userId, sessionId } = getAuth(req);
  if (!userId || !sessionId) {
    res.status(401).json({ error: 'Sign in to Glyph.' });
    return;
  }
  if (!isSameTrustedOrigin(req.get('origin'), getTrustedRequestOrigin(req))) {
    res
      .status(403)
      .json({ error: 'A same-origin browser request is required.' });
    return;
  }
  next();
});
function nativeTrackingUrls(values: string[]) {
  const urls: string[] = [];
  for (const value of values) {
    const url = new URL(value);
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password
    )
      throw new Error('Unsafe tracking URL');
    // Do not recursively wrap tracking links from quoted/forwarded copies.
    if (url.pathname.startsWith('/api/glyph/') || url.pathname === '/gmail')
      continue;
    urls.push(value);
  }
  return urls;
}

router.post('/glyph/native/prepare', async (req, res): Promise<void> => {
  const ownerId = getAuth(req).userId;
  if (!ownerId) {
    res.status(401).json({ error: 'Sign in to the Glyph connection tab.' });
    return;
  }
  const parsed = PrepareNativeMessageBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Use valid To, Cc and Bcc recipients, a subject and a message.',
    });
    return;
  }
  const data = parsed.data;
  const recipients = normalizeNativeRecipients(data);
  if (!recipients) {
    res.status(400).json({
      error:
        'Use between 1 and 100 recipients and a matching primary recipient.',
    });
    return;
  }
  if (data.senderEmail.toLowerCase() !== (await userMailboxEmail(ownerId))) {
    res.status(403).json({
      error: 'The Gmail compose account does not match the connected mailbox.',
    });
    return;
  }
  if (!data.trackOpens && !data.trackClicks) {
    res
      .status(400)
      .json({ error: 'Enable open or link tracking to add a glyph.' });
    return;
  }
  const [settings] = await db
    .select()
    .from(glyphSettings)
    .where(eq(glyphSettings.ownerId, ownerId));
  let base: string;
  try {
    base = resolveTrackingOrigin(req.get('origin'), settings?.trackingBaseUrl);
  } catch (error) {
    res.status(409).json({ error: (error as Error).message });
    return;
  }
  let urls: string[];
  try {
    urls = nativeTrackingUrls(data.urls);
  } catch {
    res.status(400).json({
      error: 'Only HTTP/HTTPS links without credentials can be tracked.',
    });
    return;
  }
  const result = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(glyphMessages)
      .where(
        and(
          eq(glyphMessages.ownerId, ownerId),
          eq(glyphMessages.nativeComposeKey, data.composeKey),
          isNull(glyphMessages.archivedAt),
        ),
      )
      .for('update');
    if (existing?.status === 'sent') return null;
    const id = existing?.id ?? randomUUID();
    const pixelToken = existing?.pixelToken ?? newToken();
    const values = {
      recipientEmail: data.recipientEmail.toLowerCase(),
      recipientName: data.recipientName,
      ...recipients,
      subject: data.subject,
      body: data.body,
      trackOpens: data.trackOpens,
      trackClicks: data.trackClicks,
    };
    if (existing)
      await tx
        .update(glyphMessages)
        .set(values)
        .where(eq(glyphMessages.id, id));
    else
      await tx.insert(glyphMessages).values({
        ...values,
        id,
        ownerId,
        pixelToken,
        nativeComposeKey: data.composeKey,
        deliverySource: 'gmail',
        rfcMessageId: `${id}@glyph.native`,
      });
    // Preserve tokens of unchanged URLs across reapplication in the same compose.
    const old = await tx
      .select()
      .from(glyphLinks)
      .where(and(eq(glyphLinks.messageId, id), isNull(glyphLinks.retiredAt)));
    const links = data.trackClicks
      ? [...new Set(urls)].map(
          (url) =>
            old.find((l) => l.url === url) ?? {
              id: randomUUID(),
              messageId: id,
              token: newToken(),
              url,
            },
        )
      : [];
    const retainedIds = new Set(links.map((link) => link.id));
    const obsolete = old.filter((link) => !retainedIds.has(link.id));
    if (obsolete.length)
      await tx
        .update(glyphLinks)
        .set({ retiredAt: new Date() })
        .where(
          and(
            eq(glyphLinks.messageId, id),
            isNull(glyphLinks.retiredAt),
            inArray(
              glyphLinks.id,
              obsolete.map((link) => link.id),
            ),
          ),
        );
    const oldIds = new Set(old.map((link) => link.id));
    const newLinks = links.filter((link) => !oldIds.has(link.id));
    if (newLinks.length) await tx.insert(glyphLinks).values(newLinks);
    return {
      messageId: id,
      pixelUrl: data.trackOpens
        ? `${base}/api/glyph/t/${pixelToken}.gif`
        : null,
      markerUrl: `${base}/gmail?glyph=${pixelToken}`,
      links: links.map((l) => ({
        url: l.url,
        trackingUrl: `${base}/api/glyph/l/${l.token}`,
      })),
    };
  });
  if (!result) {
    res.status(409).json({
      error: 'This compose was already sent. Start a fresh Gmail compose.',
    });
    return;
  }
  res.json(PrepareNativeMessageResponse.parse(result));
});
router.post('/glyph/native/sync', async (req, res): Promise<void> => {
  const ownerId = getAuth(req).userId;
  if (!ownerId) {
    res.status(401).json({ error: 'Sign in to Glyph.' });
    return;
  }
  const timing = operationTiming('native_sync_request', (fields) =>
    req.log.info(fields, 'Mailbox sync request timing'),
  );
  const canContinue = createScanBudget();
  let ok = false;
  try {
    const sent = await timing.measure('native', () =>
      syncNative(ownerId, false, canContinue),
    );
    const replies = await timing.measure('reply', () =>
      syncReplies(ownerId, canContinue),
    );
    res.json(SyncNativeMessagesResponse.parse({ ...sent, ...replies }));
    ok = true;
  } finally {
    timing.finish(ok);
  }
});
export default router;
