import { createHash, randomUUID } from 'node:crypto';
import { getAuth } from '@clerk/express';
import { Router } from 'express';
import {
  GetSlackSettingsResponse,
  UpdateSlackSettingsBody,
  UpdateSlackSettingsResponse,
  TestSlackConnectionResponse,
} from '@workspace/api-zod';
import { hasSlackAdminAccess } from '../lib/slack-access';
import {
  getTrustedRequestOrigin,
  isSameTrustedOrigin,
} from '../middlewares/clerkProxyMiddleware';
import {
  slackSettingsState,
  updateSlackSubscription,
} from '../lib/slack-settings';
import {
  postSlackActivity,
  resolveSlackDestination,
  SlackError,
} from '../lib/slack-provider';
import { glyphSystemEvents } from '@workspace/db';
import { withOwnerTransaction } from '../lib/owner-database';
import { logSafeError } from '../lib/logger';

const router = Router();
router.use('/glyph/slack', async (req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  const { userId, sessionId } = getAuth(req);
  if (!userId || !sessionId) {
    res.status(401).json({ error: 'Sign in to manage Slack alerts.' });
    return;
  }
  if (
    !['GET', 'HEAD'].includes(req.method) &&
    !isSameTrustedOrigin(req.get('origin'), getTrustedRequestOrigin(req))
  ) {
    res
      .status(403)
      .json({ error: 'A same-origin browser request is required.' });
    return;
  }
  // Reading one's own status and emergency opt-out must survive role removal
  // and provider outages. Only enabling/sharing/test-posting uses the shared app.
  if (
    ['GET', 'HEAD'].includes(req.method) ||
    (req.method === 'PUT' && req.body?.enabled === false)
  ) {
    next();
    return;
  }
  const admin = await hasSlackAdminAccess(userId);
  if (!admin) {
    res.status(403).json({
      error:
        'Administrator access is required for the shared Slack connection.',
    });
    return;
  }
  next();
});
router.get('/glyph/slack/settings', async (req, res) => {
  res.json(
    GetSlackSettingsResponse.parse(
      await slackSettingsState(getAuth(req).userId!),
    ),
  );
});
router.put('/glyph/slack/settings', async (req, res) => {
  const body = UpdateSlackSettingsBody.strict().safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: 'Provide an enabled boolean.' });
    return;
  }
  if (body.data.enabled && process.env.NODE_ENV !== 'production') {
    res.status(409).json({
      error:
        'Enable activity forwarding in published Glyph. Preview never automatically forwards email activity.',
    });
    return;
  }
  try {
    res.json(
      UpdateSlackSettingsResponse.parse(
        await updateSlackSubscription(getAuth(req).userId!, body.data.enabled),
      ),
    );
  } catch (error) {
    if (!(error instanceof SlackError)) {
      logSafeError(req.log, error, 'Slack settings could not be verified');
      res.status(503).json({
        error:
          'Could not verify the updated Slack setting. Refresh its status before trying again.',
      });
      return;
    }
    res.status(409).json({
      error: `Slack is unavailable (${error.code}). Add Replit Integrations to #ops-sales, then try again.`,
    });
  }
});
router.post('/glyph/slack/test', async (req, res) => {
  const ownerId = getAuth(req).userId!;
  const reserved = await withOwnerTransaction(ownerId, async (tx) =>
    tx
      .insert(glyphSystemEvents)
      .values({
        id: randomUUID(),
        ownerId,
        eventType: 'slack_connection_test',
        sessionFingerprint: createHash('sha256')
          .update(`slack-test:${ownerId}:${Math.floor(Date.now() / 60_000)}`)
          .digest('hex'),
      })
      .onConflictDoNothing()
      .returning({ id: glyphSystemEvents.id }),
  );
  if (!reserved.length) {
    res
      .status(429)
      .json({ error: 'Wait one minute before sending another Slack test.' });
    return;
  }
  try {
    const destination = await resolveSlackDestination();
    await postSlackActivity(
      destination.channelId,
      'Glyph connection test. No email content is included. This test does not enable automatic activity forwarding.',
      randomUUID(),
    );
    res.json(TestSlackConnectionResponse.parse({ sent: true }));
  } catch (error) {
    if (!(error instanceof SlackError)) {
      logSafeError(req.log, error, 'Slack test outcome is unknown');
      res.status(503).json({
        error:
          'Test outcome unknown. Check #ops-sales before sending another test; no automatic retry was made.',
      });
      return;
    }
    res.status(409).json({
      error: `Slack rejected the test (${error.code}). Check #ops-sales membership and permissions.`,
    });
  }
});
export default router;
