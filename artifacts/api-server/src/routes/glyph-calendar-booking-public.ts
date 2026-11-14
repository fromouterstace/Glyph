import { Router } from 'express';
import {
  BookPublicCalendarTimeResponse,
  GetPublicCalendarBookingResponse,
} from '@workspace/api-zod';
import {
  bookPublicCalendarTime,
  publicCalendarBooking,
} from '../lib/calendar-booking';
import { CalendarProviderError } from '../lib/calendar-provider-error';
import { GmailAuthorizationError } from '../lib/gmail-oauth-config';
import {
  getTrustedRequestOrigin,
  isSameTrustedOrigin,
} from '../middlewares/clerkProxyMiddleware';

const router = Router();
router.use('/glyph/public/calendar/bookings', (_req, res, next) => {
  res.set({
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex, nofollow',
  });
  next();
});

router.get(
  '/glyph/public/calendar/bookings/:token',
  async (req, res): Promise<void> => {
    res.json(
      GetPublicCalendarBookingResponse.parse(
        await publicCalendarBooking(req.params.token),
      ),
    );
  },
);

router.post(
  '/glyph/public/calendar/bookings/:token',
  async (req, res): Promise<void> => {
    if (!isSameTrustedOrigin(req.get('origin'), getTrustedRequestOrigin(req))) {
      res
        .status(403)
        .json({ error: 'A same-origin booking confirmation is required.' });
      return;
    }
    const result = await bookPublicCalendarTime(req.params.token, req.body);
    res.status(201).json(BookPublicCalendarTimeResponse.parse(result));
  },
);

router.use(
  (
    error: unknown,
    req: import('express').Request,
    res: import('express').Response,
    next: import('express').NextFunction,
  ) => {
    if (error instanceof CalendarProviderError) {
      req.log.warn(
        {
          providerStatus: error.providerStatus,
          providerReason: error.providerReason,
          failureKind: error.failureKind,
        },
        'Calendar booking availability check rejected',
      );
      if (!res.headersSent) {
        res.status(error.status).json({
          error:
            'The sender’s calendar could not confirm this booking. Ask for a fresh link.',
        });
        return;
      }
    }
    if (error instanceof GmailAuthorizationError && !res.headersSent) {
      const message =
        error.status === 400 || error.status === 404 || error.status === 410
          ? error.message
          : 'The sender’s calendar could not confirm this booking. Ask for a fresh link.';
      res.status(error.status).json({ error: message });
      return;
    }
    next(error);
  },
);

export default router;
