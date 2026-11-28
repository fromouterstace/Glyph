import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { and, count, eq, gt, lt, sql } from 'drizzle-orm';
import {
  db,
  glyphCalendarBookingOffers,
  glyphCalendarConfirmations,
  glyphCalendarSalesforceConversions,
} from '@workspace/db';
import { z } from 'zod';
import {
  calendarSearchInput,
  findAvailableSlots,
} from './calendar-availability';
import { GmailAuthorizationError, hashOAuthValue } from './gmail-oauth-config';
import { personalCalendarEvent } from './gmail-oauth-transport';
import { calendarProviderFailure } from './calendar-provider-error';
import { calendarAuthorizationStatus } from './gmail-oauth';
import { sealGmailSecret } from './gmail-oauth-config';
import { userMailboxEmail } from './gmail';
import { confirmationPurpose } from './calendar-confirmations';
import { bookingTitle } from './calendar-booking-content';

const bookingSlot = z.object({
  start: z.string().datetime({ offset: true }),
  end: z.string().datetime({ offset: true }),
});

function bookingSlotsMatchDuration(
  slots: { start: string; end: string }[],
  durationMinutes: number,
) {
  return slots.every((slot, index) => {
    const start = Date.parse(slot.start);
    const end = Date.parse(slot.end);
    if (end - start !== durationMinutes * 60_000) return false;
    if (index === 0) return true;
    const previous = slots[index - 1];
    return (
      start > Date.parse(previous.start) && start >= Date.parse(previous.end)
    );
  });
}

export const calendarBookingOfferInput = calendarSearchInput
  .extend({ slots: z.array(bookingSlot).min(1).max(5) })
  .superRefine(({ slots, durationMinutes }, context) => {
    if (!bookingSlotsMatchDuration(slots, durationMinutes))
      context.addIssue({
        code: 'custom',
        path: ['slots'],
        message:
          'Times must match the meeting length, be chronological, and not overlap.',
      });
  });
export const publicCalendarBookingInput = z.object({
  start: z.string().datetime({ offset: true }),
  guestName: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .refine(
      (value) =>
        [...value].every((character) => {
          const code = character.charCodeAt(0);
          return (
            code >= 32 &&
            !(code >= 127 && code <= 159) &&
            code !== 60 &&
            code !== 62
          );
        }),
      'Enter a valid name.',
    ),
  guestEmail: z.string().trim().email().max(254),
  confirm: z.literal(true),
});
export const bookingTokenInput = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const OFFER_DAYS = 30;
const ACTIVE_OFFER_LIMIT = 20;
const toISO = (value: Date | string) => new Date(value).toISOString();
function localDateAt(instant: string, timezone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(instant));
  const values = Object.fromEntries(
    parts.map((part) => [part.type, part.value]),
  );
  return `${values.year}-${values.month}-${values.day}`;
}

function availableForGuest(
  ownerId: string,
  search: z.infer<typeof calendarSearchInput>,
  selected: z.infer<typeof bookingSlot>[],
) {
  return findAvailableSlots(ownerId, search).then(({ slots, timezone }) => {
    const current = new Map(slots.map((slot) => [slot.start, slot.end]));
    if (
      selected.some(
        (slot) => current.get(toISO(slot.start)) !== toISO(slot.end),
      )
    )
      throw new GmailAuthorizationError(
        'One of those times is no longer available. Refresh the times and try again.',
        409,
      );
    return timezone;
  });
}

export async function createCalendarBookingOffer(
  ownerId: string,
  origin: string,
  raw: unknown,
) {
  if (process.env.NODE_ENV !== 'production' && process.env.NODE_ENV !== 'test')
    throw new GmailAuthorizationError(
      'Recipient booking links can only be created in published Glyph on glyph.rocks.',
      409,
    );
  const parsed = calendarBookingOfferInput.safeParse(raw);
  if (!parsed.success)
    throw new GmailAuthorizationError('Invalid booking times.', 400);
  const permissions = await calendarAuthorizationStatus(ownerId);
  if (!permissions.calendarConnected || !permissions.bookingConnected)
    throw new GmailAuthorizationError(
      'Enable Calendar booking links and approve permission to create event invitations.',
      409,
    );
  const input = parsed.data;
  const timezone = await availableForGuest(ownerId, input, input.slots);
  const token = randomBytes(32).toString('base64url');
  const id = randomUUID();
  const now = new Date();
  await db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${ownerId}, 8219))`,
    );
    const [active] = await tx
      .select({ total: count() })
      .from(glyphCalendarBookingOffers)
      .where(
        and(
          eq(glyphCalendarBookingOffers.ownerId, ownerId),
          eq(glyphCalendarBookingOffers.state, 'open'),
          gt(glyphCalendarBookingOffers.expiresAt, now),
        ),
      );
    if (Number(active?.total ?? 0) >= ACTIVE_OFFER_LIMIT)
      throw new GmailAuthorizationError(
        'There are too many active booking links. Wait for older links to expire.',
        429,
      );
    await tx.insert(glyphCalendarBookingOffers).values({
      id,
      ownerId,
      tokenHash: hashOAuthValue(token),
      timezone,
      durationMinutes: input.durationMinutes,
      offeredSlots: input.slots.map((slot) => ({
        start: toISO(slot.start),
        end: toISO(slot.end),
      })),
      expiresAt: new Date(now.getTime() + OFFER_DAYS * 86_400_000),
    });
  });
  const url = new URL(`/book/${token}`, origin);
  return { id, bookingUrl: url.toString(), slots: input.slots };
}

function validStoredSlots(row: typeof glyphCalendarBookingOffers.$inferSelect) {
  const parsed = z.array(bookingSlot).min(1).max(5).safeParse(row.offeredSlots);
  if (
    !parsed.success ||
    !bookingSlotsMatchDuration(parsed.data, row.durationMinutes)
  )
    throw new GmailAuthorizationError('This booking link is unavailable.', 410);
  return parsed.data.map((slot) => ({
    start: toISO(slot.start),
    end: toISO(slot.end),
  }));
}

async function offerByToken(token: string) {
  if (!bookingTokenInput.safeParse(token).success)
    throw new GmailAuthorizationError('This booking link was not found.', 404);
  const [row] = await db
    .select()
    .from(glyphCalendarBookingOffers)
    .where(eq(glyphCalendarBookingOffers.tokenHash, hashOAuthValue(token)));
  if (!row)
    throw new GmailAuthorizationError('This booking link was not found.', 404);
  return row;
}

export async function publicCalendarBooking(token: string) {
  const offer = await offerByToken(token);
  if (offer.state === 'revoked')
    throw new GmailAuthorizationError(
      'This booking link is no longer available.',
      410,
    );
  if (offer.state === 'booked') {
    const [confirmation] = await db
      .select({ status: glyphCalendarConfirmations.status })
      .from(glyphCalendarConfirmations)
      .where(eq(glyphCalendarConfirmations.offerId, offer.id));
    return {
      state: 'booked' as const,
      timezone: offer.timezone,
      durationMinutes: offer.durationMinutes,
      expiresAt: offer.expiresAt.toISOString(),
      slots: [],
      confirmationStatus: confirmation?.status ?? 'not_requested',
    };
  }
  if (offer.expiresAt.getTime() <= Date.now())
    throw new GmailAuthorizationError('This booking link has expired.', 410);
  return {
    state: 'open' as const,
    timezone: offer.timezone,
    durationMinutes: offer.durationMinutes,
    expiresAt: offer.expiresAt.toISOString(),
    slots: validStoredSlots(offer),
  };
}

type BookingRow = typeof glyphCalendarBookingOffers.$inferSelect;

function eventPayload(
  eventId: string,
  slot: { start: string; end: string },
  timezone: string,
  guestName: string,
  guestEmail: string,
) {
  return {
    id: eventId,
    summary: bookingTitle(guestName),
    description: 'Scheduled using a Glyph booking link.',
    start: { dateTime: slot.start, timeZone: timezone },
    end: { dateTime: slot.end, timeZone: timezone },
    attendees: [{ email: guestEmail, displayName: guestName }],
  };
}

export async function calendarEventIdempotently(
  ownerId: string,
  eventId: string,
  payload: ReturnType<typeof eventPayload>,
) {
  const inserted = await personalCalendarEvent(
    ownerId,
    eventId,
    'POST',
    payload,
  );
  if (inserted.ok) return eventId;
  if (inserted.status !== 409)
    throw await calendarProviderFailure(inserted, 'booking');
  if (await matchingCalendarEvent(ownerId, eventId, payload)) return eventId;
  throw new GmailAuthorizationError(
    'Google could not confirm the event. The booking status is uncertain; retry this link before choosing another time.',
    503,
  );
}

async function matchingCalendarEvent(
  ownerId: string,
  eventId: string,
  payload: ReturnType<typeof eventPayload>,
) {
  const existing = await personalCalendarEvent(ownerId, eventId, 'GET');
  if (existing.status === 404) return false;
  if (!existing.ok)
    throw new GmailAuthorizationError(
      'Google could not confirm the event. The booking status is uncertain; retry this link before choosing another time.',
      503,
    );
  const parsed = z
    .object({
      id: z.string(),
      status: z.string().optional(),
      start: z.object({ dateTime: z.string().datetime({ offset: true }) }),
      end: z.object({ dateTime: z.string().datetime({ offset: true }) }),
      attendees: z.array(z.object({ email: z.string() })),
    })
    .safeParse(await existing.json());
  const event = parsed.success ? parsed.data : null;
  const sameEvent =
    event?.id === eventId &&
    event.status !== 'cancelled' &&
    Date.parse(event.start.dateTime) === Date.parse(payload.start.dateTime) &&
    Date.parse(event.end.dateTime) === Date.parse(payload.end.dateTime) &&
    event.attendees.some(
      (attendee) =>
        typeof attendee.email === 'string' &&
        attendee.email.toLowerCase() === payload.attendees[0]?.email,
    );
  if (!sameEvent)
    throw new GmailAuthorizationError(
      'This time could not be confirmed. Refresh availability.',
      409,
    );
  return true;
}

async function createOrRecoverCalendarEvent(
  row: BookingRow,
  slot: { start: string; end: string },
  guestName: string,
  guestEmail: string,
) {
  const eventId = `g${createHash('sha256').update(row.id).digest('hex')}`;
  const payload = eventPayload(
    eventId,
    slot,
    row.timezone,
    guestName,
    guestEmail,
  );
  try {
    await availableForGuest(
      row.ownerId,
      {
        startDate: localDateAt(slot.start, row.timezone),
        days: 1,
        durationMinutes: row.durationMinutes,
      },
      [slot],
    );
  } catch (error) {
    // A previous insert may have succeeded before its response or DB commit
    // failed. That event now makes the slot busy; reconcile it, never reinsert.
    if (
      error instanceof GmailAuthorizationError &&
      error.status === 409 &&
      (await matchingCalendarEvent(row.ownerId, eventId, payload))
    )
      return eventId;
    throw error;
  }
  return calendarEventIdempotently(row.ownerId, eventId, payload);
}

function validateOfferState(row: BookingRow, start: string, emailHash: string) {
  if (row.state === 'booked') {
    if (
      row.bookedStart?.toISOString() === start &&
      row.guestEmailHash === emailHash
    )
      return {
        start: row.bookedStart.toISOString(),
        end: row.bookedEnd!.toISOString(),
      };
    throw new GmailAuthorizationError(
      'A time on this link has already been booked.',
      410,
    );
  }
  if (row.state !== 'open' || row.expiresAt.getTime() <= Date.now())
    throw new GmailAuthorizationError(
      'This booking link has expired or was revoked.',
      410,
    );
  return null;
}

export async function bookPublicCalendarTime(token: string, raw: unknown) {
  const parsed = publicCalendarBookingInput.safeParse(raw);
  if (!parsed.success)
    throw new GmailAuthorizationError(
      'Enter a valid name, email, and time.',
      400,
    );
  const offer = await offerByToken(token);
  const guestName = parsed.data.guestName.replace(/\s+/g, ' ');
  const guestEmail = parsed.data.guestEmail.trim().toLowerCase();
  const emailHash = hashOAuthValue(guestEmail);
  const start = toISO(parsed.data.start);
  const slot = validStoredSlots(offer).find((item) => item.start === start);
  if (!slot)
    throw new GmailAuthorizationError(
      'Choose one of the times offered in this link.',
      400,
    );
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${offer.ownerId}, 8219))`,
    );
    const [row] = await tx
      .select()
      .from(glyphCalendarBookingOffers)
      .where(eq(glyphCalendarBookingOffers.id, offer.id))
      .for('update');
    if (!row)
      throw new GmailAuthorizationError(
        'This booking link was not found.',
        404,
      );
    const repeated = validateOfferState(row, start, emailHash);
    if (repeated) {
      const [confirmation] = await tx
        .select({ status: glyphCalendarConfirmations.status })
        .from(glyphCalendarConfirmations)
        .where(eq(glyphCalendarConfirmations.offerId, row.id));
      return {
        state: 'booked' as const,
        ...repeated,
        timezone: row.timezone,
        confirmationStatus: confirmation?.status ?? 'not_requested',
      };
    }
    const [overlap] = await tx
      .select({ id: glyphCalendarBookingOffers.id })
      .from(glyphCalendarBookingOffers)
      .where(
        and(
          eq(glyphCalendarBookingOffers.ownerId, row.ownerId),
          eq(glyphCalendarBookingOffers.state, 'booked'),
          lt(glyphCalendarBookingOffers.bookedStart, new Date(slot.end)),
          gt(glyphCalendarBookingOffers.bookedEnd, new Date(slot.start)),
        ),
      )
      .limit(1);
    if (overlap)
      throw new GmailAuthorizationError(
        'That time overlaps a booking already made. Ask the sender for fresh times.',
        409,
      );
    const eventId = await createOrRecoverCalendarEvent(
      row,
      slot,
      guestName,
      guestEmail,
    );
    const mailbox = await userMailboxEmail(row.ownerId);
    const [booked] = await tx
      .update(glyphCalendarBookingOffers)
      .set({
        state: 'booked',
        bookedStart: new Date(slot.start),
        bookedEnd: new Date(slot.end),
        guestEmailHash: emailHash,
        googleEventId: eventId,
        bookedAt: new Date(),
      })
      .where(
        and(
          eq(glyphCalendarBookingOffers.id, row.id),
          eq(glyphCalendarBookingOffers.state, 'open'),
        ),
      )
      .returning();
    if (!booked)
      throw new GmailAuthorizationError(
        'This time has already been booked.',
        409,
      );
    await tx.insert(glyphCalendarConfirmations).values({
      offerId: row.id,
      encryptedPayload: sealGmailSecret(
        JSON.stringify({
          mailbox,
          guestName,
          guestEmail,
          start: slot.start,
          end: slot.end,
        }),
        confirmationPurpose(row.ownerId, row.id),
      ),
    });
    await tx.insert(glyphCalendarSalesforceConversions).values({
      offerId: row.id,
      encryptedPayload: sealGmailSecret(
        JSON.stringify({ guestName, guestEmail }),
        `calendar-salesforce-conversion:${row.ownerId}:${row.id}`,
      ),
    });
    return {
      state: 'booked' as const,
      start: slot.start,
      end: slot.end,
      timezone: row.timezone,
      confirmationStatus: 'pending',
    };
  });
}
