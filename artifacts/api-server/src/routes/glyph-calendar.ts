import { Router } from 'express';
import { getAuth } from '@clerk/express';
import {
  GmailAuthorizationError,
  gmailOAuthConfig,
} from '../lib/gmail-oauth-config';
import { CalendarProviderError } from '../lib/calendar-provider-error';
import {
  availabilityFor,
  calendarAvailabilityInput,
  calendarSearchInput,
  findAvailableSlots,
  saveAvailability,
} from '../lib/calendar-availability';
import { createCalendarBookingOffer } from '../lib/calendar-booking';
import {
  beginGmailAuthorization,
  calendarAuthorizationStatus,
} from '../lib/gmail-oauth';
import {
  getTrustedRequestOrigin,
  isSameTrustedOrigin,
} from '../middlewares/clerkProxyMiddleware';
import {
  BeginCalendarAuthorizationResponse,
  FindCalendarSlotsBody,
  FindCalendarSlotsResponse,
  GetCalendarAvailabilityResponse,
  UpdateCalendarAvailabilityBody,
  UpdateCalendarAvailabilityResponse,
} from '@workspace/api-zod';

const router = Router();
router.use('/glyph/calendar', (req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  const { userId, sessionId } = getAuth(req);
  if (!userId || !sessionId) {
    res.status(401).json({ error: 'Sign in to use calendar availability.' });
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
  next();
});

router.get('/glyph/calendar/availability', async (req, res): Promise<void> => {
  const ownerId = getAuth(req).userId!;
  const [status, availability] = await Promise.all([
    calendarAuthorizationStatus(ownerId),
    availabilityFor(ownerId),
  ]);
  res.json(
    GetCalendarAvailabilityResponse.parse({
      ...status,
      ...availability,
      readOnly: false,
    }),
  );
});

router.patch(
  '/glyph/calendar/availability',
  async (req, res): Promise<void> => {
    const parsed = UpdateCalendarAvailabilityBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid custom availability.' });
      return;
    }
    const ownerId = getAuth(req).userId!;
    const data = calendarAvailabilityInput.safeParse(parsed.data);
    if (!data.success) {
      res.status(400).json({
        error: data.error.issues[0]?.message ?? 'Invalid custom availability.',
      });
      return;
    }
    await saveAvailability(ownerId, data.data);
    const [status, availability] = await Promise.all([
      calendarAuthorizationStatus(ownerId),
      availabilityFor(ownerId),
    ]);
    res.json(
      UpdateCalendarAvailabilityResponse.parse({
        ...status,
        ...availability,
        readOnly: false,
      }),
    );
  },
);

router.post(
  '/glyph/calendar/authorization',
  async (req, res): Promise<void> => {
    const { userId, sessionId } = getAuth(req);
    const authorizationUrl = await beginGmailAuthorization(
      userId!,
      sessionId!,
      getTrustedRequestOrigin(req)!,
      'calendar',
    );
    res.json(BeginCalendarAuthorizationResponse.parse({ authorizationUrl }));
  },
);

router.post(
  '/glyph/calendar/booking-authorization',
  async (req, res): Promise<void> => {
    const { userId, sessionId } = getAuth(req);
    const authorizationUrl = await beginGmailAuthorization(
      userId!,
      sessionId!,
      getTrustedRequestOrigin(req)!,
      'calendar_booking',
    );
    res.json(BeginCalendarAuthorizationResponse.parse({ authorizationUrl }));
  },
);

router.post(
  '/glyph/calendar/booking-offers',
  async (req, res): Promise<void> => {
    const offer = await createCalendarBookingOffer(
      getAuth(req).userId!,
      gmailOAuthConfig().origin,
      req.body,
    );
    res.status(201).json({ bookingUrl: offer.bookingUrl });
  },
);

router.post('/glyph/calendar/slots', async (req, res): Promise<void> => {
  const parsed = FindCalendarSlotsBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid availability search.' });
    return;
  }
  const input = calendarSearchInput.safeParse({
    ...parsed.data,
    startDate: parsed.data.startDate.toISOString().slice(0, 10),
  });
  if (!input.success) {
    res.status(400).json({
      error: input.error.issues[0]?.message ?? 'Invalid availability search.',
    });
    return;
  }
  const result = await findAvailableSlots(getAuth(req).userId!, input.data);
  res.json(FindCalendarSlotsResponse.parse(result));
});

router.use(
  (
    error: unknown,
    req: import('express').Request,
    res: import('express').Response,
    next: import('express').NextFunction,
  ) => {
    if (error instanceof CalendarProviderError)
      req.log.warn(
        {
          providerStatus: error.providerStatus,
          providerReason: error.providerReason,
          failureKind: error.failureKind,
        },
        'Google Calendar request rejected',
      );
    if (error instanceof GmailAuthorizationError && !res.headersSent) {
      res.status(error.status).json({ error: error.message });
      return;
    }
    next(error);
  },
);

export default router;
