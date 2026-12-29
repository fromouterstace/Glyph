import { Router, type Request } from 'express';
import {
  getTrustedRequestOrigin,
  isSameTrustedOrigin,
} from '../middlewares/clerkProxyMiddleware';
import { operationTiming } from '../lib/operation-timing';
import { safeMailboxOwnership } from '../lib/gmail';
import glyphActivityRouter from './glyph-activity';
import glyphAttachmentsRouter from './glyph-attachments';
import glyphCompaniesRouter from './glyph-companies';
import glyphContactsRouter from './glyph-contacts';
import glyphEngagementRouter from './glyph-engagement';
import glyphMessageDraftsRouter from './glyph-message-drafts';
import glyphMessageQueriesRouter from './glyph-message-queries';
import glyphMessageSendRouter from './glyph-message-send';
import glyphNativeRouter from './glyph-native';
import { userId } from './glyph-route-context';
import glyphSettingsRouter from './glyph-settings';

const router = Router();

async function checkWriteMailbox(req: Request, ownerId: string) {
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

// Every account-data child stays nested after the same authenticated,
// same-origin, mailbox-aware boundary. Sibling router order is not authority.
router.use(
  glyphAttachmentsRouter,
  glyphMessageQueriesRouter,
  glyphMessageDraftsRouter,
  glyphMessageSendRouter,
  glyphActivityRouter,
  glyphSettingsRouter,
  glyphNativeRouter,
  glyphContactsRouter,
  glyphCompaniesRouter,
  glyphEngagementRouter,
);

export default router;
