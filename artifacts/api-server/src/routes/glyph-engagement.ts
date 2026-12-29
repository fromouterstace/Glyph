import { clerkClient } from '@clerk/express';
import { Router } from 'express';
import {
  EraseContactTrackingDataBody,
  EraseContactTrackingDataResponse,
  GetEngagementReportQueryParams,
  GetEngagementReportResponse,
  GetTrackingPrivacyResponse,
  RevealTrackingEventResponse,
  SetTrackingOptOutBody,
  SetTrackingOptOutResponse,
  UpdateTrackingPrivacyBody,
  UpdateTrackingPrivacyResponse,
} from '@workspace/api-zod';
import {
  engagementReport,
  eraseContactData,
  readPrivacy,
  revealEvent,
  savePrivacy,
  setOptOut,
} from '../lib/engagement-report';
import { inNetwork } from '../lib/ip-intelligence';
import { isSystemAdmin } from '../lib/system-admin';
import { userId } from './glyph-route-context';

// Mounted inside the account router, after sign-in and same-origin checks.
const router = Router();

const day = /^\d{4}-\d{2}-\d{2}$/;

router.get('/glyph/engagement', async (req, res): Promise<void> => {
  const query = GetEngagementReportQueryParams.safeParse(req.query);
  const { from, to } = req.query;
  if (
    !query.success ||
    [from, to].some((value) => value && !day.test(String(value)))
  ) {
    res.status(400).json({ error: 'Invalid engagement filters.' });
    return;
  }
  res.json(
    GetEngagementReportResponse.parse(
      await engagementReport(userId(req)!, {
        ...query.data,
        from: from ? String(from) : undefined,
        to: to ? String(to) : undefined,
      }),
    ),
  );
});

router.get('/glyph/engagement/privacy', async (req, res): Promise<void> => {
  res.json(GetTrackingPrivacyResponse.parse(await readPrivacy(userId(req)!)));
});

router.put('/glyph/engagement/privacy', async (req, res): Promise<void> => {
  const body = UpdateTrackingPrivacyBody.safeParse(req.body);
  const validBlocks = body.success
    ? body.data.internalNetworks.every((block) =>
        inNetwork(block.split('/')[0], block),
      )
    : false;
  if (!body.success || !validBlocks) {
    res.status(400).json({
      error: 'Check the retention period and network addresses.',
    });
    return;
  }
  res.json(
    UpdateTrackingPrivacyResponse.parse(
      await savePrivacy(userId(req)!, body.data),
    ),
  );
});

router.post('/glyph/engagement/opt-outs', async (req, res): Promise<void> => {
  const body = SetTrackingOptOutBody.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: 'Provide an email address.' });
    return;
  }
  res.json(
    SetTrackingOptOutResponse.parse(
      await setOptOut(userId(req)!, body.data.email, body.data.optedOut),
    ),
  );
});

router.post('/glyph/engagement/erase', async (req, res): Promise<void> => {
  const body = EraseContactTrackingDataBody.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: 'Provide an email address.' });
    return;
  }
  res.json(
    EraseContactTrackingDataResponse.parse(
      await eraseContactData(userId(req)!, body.data.email),
    ),
  );
});

// Raw addresses need the administrator role and ownership of the message.
router.post(
  '/glyph/engagement/events/:eventId/reveal',
  async (req, res): Promise<void> => {
    const ownerId = userId(req)!;
    const admin = await isSystemAdmin(
      ownerId,
      process.env.GLYPH_ADMIN_EMAILS,
      (id) => clerkClient.users.getUser(id),
      process.env.GLYPH_ADMIN_EXISTING_USERS_BEFORE,
    );
    if (!admin) {
      res.status(403).json({ error: 'Administrator access is required.' });
      return;
    }
    const details = await revealEvent(ownerId, String(req.params.eventId));
    if (!details) {
      res.status(404).json({ error: 'No technical details for this event.' });
      return;
    }
    res.json(RevealTrackingEventResponse.parse(details));
  },
);

export default router;
