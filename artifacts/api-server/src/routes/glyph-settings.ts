import { eq } from 'drizzle-orm';
import { Router } from 'express';
import { getAuth } from '@clerk/express';
import { glyphSettings } from '@workspace/db';
import {
  GetConnectionResponse,
  GetSettingsResponse,
  UpdateSettingsBody,
  UpdateSettingsResponse,
} from '@workspace/api-zod';
import { withOwnerTransaction } from '../lib/owner-database';
import { ownsMailbox, userMailboxEmail } from '../lib/gmail';
import { settingsFor } from '../lib/glyph-settings-data';
import { logSafeError } from '../lib/logger';
import { resolveTrackingOrigin } from '../lib/tracking-origin';
import { userId } from './glyph-route-context';

const router = Router();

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
  const ownerId = getAuth(req).userId;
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

export default router;
