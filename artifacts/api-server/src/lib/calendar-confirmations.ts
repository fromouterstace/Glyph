import { and, eq, inArray, lt, or } from 'drizzle-orm';
import {
  db,
  glyphCalendarBookingOffers as offers,
  glyphCalendarConfirmations as confirmations,
} from '@workspace/db';
import { z } from 'zod';
import { openGmailSecret } from './gmail-oauth-config';
import { deliverAlert, withinDeadline } from './alert-policy';
import {
  escapeHtml,
  findSentMessage,
  mimeMessage,
  ownsMailbox,
  userGmailRequest,
  userMailboxEmail,
} from './gmail';
import {
  bookingConfirmationText,
  bookingTitle,
} from './calendar-booking-content';
import { logger, logSafeError } from './logger';

const payloadInput = z.object({
  mailbox: z.string().email(),
  guestEmail: z.string().email(),
  guestName: z.string().min(1).max(120),
  start: z.string().datetime(),
  end: z.string().datetime(),
});
let running = false;
export const confirmationPurpose = (owner: string, id: string) =>
  `calendar-confirmation:${owner}:${id}`;

async function deliver(
  row: typeof confirmations.$inferSelect,
  ownerId: string,
) {
  const payload = payloadInput.parse(
    JSON.parse(
      openGmailSecret(
        row.encryptedPayload,
        confirmationPurpose(ownerId, row.offerId),
      ),
    ),
  );
  if (
    !(await withinDeadline(ownsMailbox(ownerId))) ||
    (await withinDeadline(userMailboxEmail(ownerId))) !== payload.mailbox
  ) {
    await db
      .update(confirmations)
      .set({ updatedAt: new Date() })
      .where(eq(confirmations.offerId, row.offerId));
    return;
  }
  const rfcMessageId = `glyph-booking-${row.offerId}@glyph.rocks`;
  await deliverAlert(row.status, {
    claim: async () => {
      const claimed = await db
        .update(confirmations)
        .set({ status: 'sending', updatedAt: new Date() })
        .where(
          and(
            eq(confirmations.offerId, row.offerId),
            eq(confirmations.status, 'pending'),
          ),
        )
        .returning({ id: confirmations.offerId });
      return claimed.length === 1;
    },
    send: async () => {
      const body = bookingConfirmationText(payload);
      const response = await withinDeadline(
        userGmailRequest(ownerId, '/messages/send', {
          method: 'POST',
          body: JSON.stringify({
            raw: mimeMessage({
              from: payload.mailbox,
              to: payload.guestEmail,
              toEmails: [...new Set([payload.guestEmail, payload.mailbox])],
              subject: `Confirmed: ${bookingTitle(payload.guestName)}`,
              body,
              html: `<pre>${escapeHtml(body)}</pre>`,
              rfcMessageId,
            }),
          }),
        }),
      );
      if (!response.ok)
        throw new Error('Booking confirmation send not confirmed');
      const result = z
        .object({ id: z.string().min(1) })
        .parse(await withinDeadline(response.json()));
      return result.id;
    },
    reconcile: () => withinDeadline(findSentMessage(ownerId, rfcMessageId)),
    finish: async (status, gmailId) => {
      await db
        .update(confirmations)
        .set({
          status,
          gmailId,
          updatedAt: new Date(),
          ...(status === 'sent' ? { encryptedPayload: '' } : {}),
        })
        .where(
          and(
            eq(confirmations.offerId, row.offerId),
            inArray(confirmations.status, ['sending', 'uncertain']),
          ),
        );
    },
  });
}

export async function drainCalendarConfirmations(offerId?: string) {
  if (running) return;
  running = true;
  try {
    const rows = await db
      .select({ delivery: confirmations, ownerId: offers.ownerId })
      .from(confirmations)
      .innerJoin(offers, eq(confirmations.offerId, offers.id))
      .where(
        and(
          eq(offers.state, 'booked'),
          offerId ? eq(confirmations.offerId, offerId) : undefined,
          or(
            eq(confirmations.status, 'pending'),
            and(
              inArray(confirmations.status, ['sending', 'uncertain']),
              lt(confirmations.updatedAt, new Date(Date.now() - 300_000)),
            ),
          ),
        ),
      )
      .orderBy(confirmations.updatedAt)
      .limit(25);
    for (const { delivery, ownerId } of rows) {
      try {
        await deliver(delivery, ownerId);
      } catch (error) {
        logSafeError(
          logger,
          error,
          'Booking confirmation deferred; uncertain sends are never repeated',
          'warn',
        );
        await db
          .update(confirmations)
          .set({ updatedAt: new Date() })
          .where(eq(confirmations.offerId, delivery.offerId));
      }
    }
  } catch (error) {
    logSafeError(logger, error, 'Booking confirmation queue unavailable');
  } finally {
    running = false;
  }
}

export function startCalendarConfirmationWorker() {
  void drainCalendarConfirmations();
  const timer = setInterval(() => void drainCalendarConfirmations(), 5_000);
  timer.unref();
  return () => clearInterval(timer);
}
