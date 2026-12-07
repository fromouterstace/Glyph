import { Router, type Request, type Response } from 'express';
import { SendMessageResponse } from '@workspace/api-zod';
import {
  claimDraftForSend,
  confirmSentMessage,
} from '../lib/message-lifecycle';
import { findSentMessage, userMailboxEmail } from '../lib/gmail';
import { ownMessage, responseMessage } from '../lib/glyph-message-view';
import { settingsFor } from '../lib/glyph-settings-data';
import { prepareWebSend } from '../lib/prepare-web-send';
import { resolveTrackingOrigin } from '../lib/tracking-origin';
import { submitClaimedWebSend } from '../lib/web-send-submission';
import { WebReplyError } from '../lib/web-replies';
import { userId } from './glyph-route-context';

const router = Router();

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
  const ownerId = userId(req)!;
  const id = String(req.params.id);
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

export default router;
