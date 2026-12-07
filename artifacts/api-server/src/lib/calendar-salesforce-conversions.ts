import { randomUUID } from 'node:crypto';
import { and, eq, inArray, lt, lte, or } from 'drizzle-orm';
import {
  db,
  glyphCalendarBookingOffers as offers,
  glyphCalendarSalesforceConversions as conversions,
} from '@workspace/db';
import { z } from 'zod';
import { openGmailSecret } from './gmail-oauth-config';
import { salesforceIdentity, SalesforceError } from './salesforce-provider';
import type { SalesforceIdentity } from './salesforce-types';
import { convertLeadForBookedMeeting } from './salesforce-lead-conversion';
import { hasSalesforceAdminAccess } from './salesforce-access';
import { logger, logSafeError } from './logger';

const payloadSchema = z.object({
  guestEmail: z.string().email().max(254),
  guestName: z.string().min(1).max(120),
});
const purpose = (ownerId: string, offerId: string) =>
  `calendar-salesforce-conversion:${ownerId}:${offerId}`;
type TerminalStatus =
  'converted' | 'already_converted' | 'no_match' | 'ambiguous' | 'blocked';
const leaseDurationMs = 120_000;
const retryDelayMs = 5 * 60_000;
let running = false;

type ConversionRow = typeof conversions.$inferSelect;

async function claimNext(offerId?: string) {
  return db.transaction(async (tx) => {
    const now = new Date();
    const [row] = await tx
      .select()
      .from(conversions)
      .where(
        and(
          offerId ? eq(conversions.offerId, offerId) : undefined,
          or(
            and(
              inArray(conversions.status, ['queued', 'retry']),
              lte(conversions.nextAt, now),
            ),
            and(
              eq(conversions.status, 'processing'),
              lt(conversions.leaseUntil, now),
            ),
          ),
        ),
      )
      .orderBy(conversions.nextAt, conversions.offerId)
      .limit(1)
      .for('update', { skipLocked: true });
    if (!row) return null;
    const leaseToken = randomUUID();
    const [claimed] = await tx
      .update(conversions)
      .set({
        status: 'processing',
        leaseToken,
        leaseUntil: new Date(now.getTime() + leaseDurationMs),
        updatedAt: now,
      })
      .where(eq(conversions.offerId, row.offerId))
      .returning();
    return claimed ? { row: claimed, leaseToken } : null;
  });
}

async function conversionOwner(offerId: string) {
  const [offer] = await db
    .select({ ownerId: offers.ownerId, state: offers.state })
    .from(offers)
    .where(eq(offers.id, offerId));
  if (!offer || offer.state !== 'booked')
    throw new SalesforceError('booking_owner_unavailable');
  return offer.ownerId;
}

async function persistIdentity(
  row: ConversionRow,
  leaseToken: string,
  identity: SalesforceIdentity,
) {
  if (
    row.organizationId &&
    (row.organizationId !== identity.organizationId ||
      row.userId !== identity.userId)
  )
    throw new SalesforceError('connection_changed');
  if (row.organizationId) return;
  const [updated] = await db
    .update(conversions)
    .set({
      organizationId: identity.organizationId,
      userId: identity.userId,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(conversions.offerId, row.offerId),
        eq(conversions.status, 'processing'),
        eq(conversions.leaseToken, leaseToken),
      ),
    )
    .returning({ offerId: conversions.offerId });
  if (!updated) throw new SalesforceError('conversion_lease_lost');
}

async function finish(
  row: ConversionRow,
  leaseToken: string,
  status: TerminalStatus,
  values: { opportunityId?: string | null; errorCode?: string | null } = {},
) {
  await db
    .update(conversions)
    .set({
      status,
      encryptedPayload: '',
      opportunityId: values.opportunityId ?? null,
      errorCode: values.errorCode ?? null,
      nextAt: new Date(),
      leaseUntil: null,
      leaseToken: null,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(conversions.offerId, row.offerId),
        eq(conversions.status, 'processing'),
        eq(conversions.leaseToken, leaseToken),
      ),
    );
}

async function retry(row: ConversionRow, leaseToken: string, error: unknown) {
  const retryMs =
    error instanceof SalesforceError && error.code === 'rate_limited'
      ? Math.max(60_000, Math.min(86_400_000, error.retryAfter * 1000))
      : retryDelayMs;
  await db
    .update(conversions)
    .set({
      status: 'retry',
      errorCode:
        error instanceof SalesforceError
          ? error.code
          : 'conversion_unavailable',
      nextAt: new Date(Date.now() + retryMs),
      leaseUntil: null,
      leaseToken: null,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(conversions.offerId, row.offerId),
        eq(conversions.status, 'processing'),
        eq(conversions.leaseToken, leaseToken),
      ),
    );
}

async function processConversion(
  row: ConversionRow,
  leaseToken: string,
  ownerId: string,
) {
  if (!(await hasSalesforceAdminAccess(ownerId))) {
    await finish(row, leaseToken, 'blocked', {
      errorCode: 'administrator_access_required',
    });
    return;
  }
  const payload = payloadSchema.parse(
    JSON.parse(
      openGmailSecret(row.encryptedPayload, purpose(ownerId, row.offerId)),
    ),
  );
  const identity = await salesforceIdentity();
  await persistIdentity(row, leaseToken, identity);
  const result = await convertLeadForBookedMeeting(
    payload.guestEmail,
    payload.guestName,
    identity,
  );
  await finish(row, leaseToken, result.status, {
    opportunityId:
      result.status === 'converted' || result.status === 'already_converted'
        ? result.opportunityId
        : null,
  });
}

export async function drainCalendarSalesforceConversions(offerId?: string) {
  if (running) return;
  running = true;
  try {
    for (let count = 0; count < 25; count++) {
      const claimed = await claimNext(offerId);
      if (!claimed) break;
      const { row, leaseToken } = claimed;
      try {
        const ownerId = await conversionOwner(row.offerId);
        await processConversion(row, leaseToken, ownerId);
      } catch (error) {
        if (
          error instanceof SalesforceError &&
          [
            'connection_changed',
            'conversion_lease_lost',
            'booking_owner_unavailable',
          ].includes(error.code)
        ) {
          await finish(row, leaseToken, 'blocked', { errorCode: error.code });
        } else {
          await retry(row, leaseToken, error);
          logSafeError(
            logger,
            error,
            'Booked Salesforce Lead conversion deferred for safe retry',
            'warn',
          );
        }
      }
    }
  } catch (error) {
    logSafeError(
      logger,
      error,
      'Booked Salesforce Lead conversion queue unavailable',
    );
  } finally {
    running = false;
  }
}

export function startCalendarSalesforceConversionWorker() {
  if (process.env.NODE_ENV !== 'production') return () => {};
  void drainCalendarSalesforceConversions();
  const timer = setInterval(
    () => void drainCalendarSalesforceConversions(),
    60_000,
  );
  timer.unref();
  return () => clearInterval(timer);
}
