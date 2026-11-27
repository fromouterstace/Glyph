import { and, eq, gte, inArray, isNull, lt, lte, sql } from 'drizzle-orm';
import {
  db,
  glyphEvents as events,
  glyphMessages as messages,
  glyphSalesforceSettings as settings,
  glyphSalesforceDeliveries as deliveries,
  type SalesforceDelivery,
  type SalesforceSettings,
} from '@workspace/db';
import { withOwnerTransaction } from './owner-database';
import { salesforceActivityTypes } from './salesforce-policy';

export function currentSalesforceConsent(
  row: SalesforceDelivery,
  config: SalesforceSettings | null,
  time: Date,
) {
  return (
    !!config?.enabled &&
    row.consentId === config.consentId &&
    row.organizationId === config.organizationId &&
    row.userId === config.userId &&
    time >= config.enabledSince &&
    time.getTime() <= Date.now()
  );
}
export async function enqueueSalesforceActivity() {
  const rows = await db
    .select({ eventId: events.id, config: settings })
    .from(events)
    .innerJoin(messages, eq(messages.id, events.messageId))
    .innerJoin(settings, eq(settings.ownerId, messages.ownerId))
    .leftJoin(deliveries, eq(deliveries.eventId, events.id))
    .where(
      and(
        eq(settings.enabled, true),
        eq(messages.status, 'sent'),
        eq(events.automated, false),
        inArray(events.type, [...salesforceActivityTypes]),
        gte(events.occurredAt, settings.enabledSince),
        lte(events.occurredAt, new Date()),
        isNull(deliveries.eventId),
      ),
    )
    .orderBy(events.occurredAt, events.id)
    .limit(25);
  for (const { eventId, config } of rows)
    await db
      .insert(deliveries)
      .values({
        eventId,
        consentId: config.consentId,
        organizationId: config.organizationId,
        userId: config.userId,
      })
      .onConflictDoNothing();
}
export function pendingSalesforceActivity() {
  return db
    .select({ delivery: deliveries, event: events, message: messages })
    .from(deliveries)
    .innerJoin(events, eq(events.id, deliveries.eventId))
    .innerJoin(messages, eq(messages.id, events.messageId))
    .where(
      and(eq(deliveries.status, 'pending'), lte(deliveries.nextAt, new Date())),
    )
    .orderBy(deliveries.nextAt, deliveries.eventId)
    .limit(25);
}
export async function claimSalesforceActivity(
  row: SalesforceDelivery,
  ownerId: string,
) {
  return withOwnerTransaction(ownerId, async (tx) => {
    const [config] = await tx
      .select()
      .from(settings)
      .where(eq(settings.ownerId, ownerId))
      .for('update');
    const [event] = await tx
      .select({ time: events.occurredAt })
      .from(events)
      .innerJoin(messages, eq(messages.id, events.messageId))
      .where(
        and(
          eq(events.id, row.eventId),
          eq(messages.ownerId, ownerId),
          eq(messages.status, 'sent'),
          eq(events.automated, false),
          inArray(events.type, [...salesforceActivityTypes]),
        ),
      );
    if (
      !event ||
      !currentSalesforceConsent(row, config ?? null, event.time) ||
      row.attempts >= 8
    ) {
      await tx
        .update(deliveries)
        .set({ status: 'suppressed', updatedAt: new Date() })
        .where(
          and(
            eq(deliveries.eventId, row.eventId),
            eq(deliveries.status, 'pending'),
          ),
        );
      return false;
    }
    const claimed = await tx
      .update(deliveries)
      .set({
        status: 'sending',
        attempts: sql`${deliveries.attempts}+1`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(deliveries.eventId, row.eventId),
          eq(deliveries.status, 'pending'),
          eq(deliveries.consentId, config!.consentId),
          lt(deliveries.attempts, 8),
        ),
      )
      .returning({ id: deliveries.eventId });
    return claimed.length === 1;
  });
}
export async function salesforceConsentStillValid(
  row: SalesforceDelivery,
  ownerId: string,
  time: Date,
) {
  return withOwnerTransaction(ownerId, async (tx) => {
    const [config] = await tx
      .select()
      .from(settings)
      .where(eq(settings.ownerId, ownerId));
    const [live] = await tx
      .select({ status: deliveries.status })
      .from(deliveries)
      .where(eq(deliveries.eventId, row.eventId));
    return (
      live?.status === 'sending' &&
      currentSalesforceConsent(row, config ?? null, time)
    );
  });
}
export async function finishSalesforceActivity(
  eventId: string,
  values: Partial<typeof deliveries.$inferInsert>,
) {
  const rows = await db
    .update(deliveries)
    .set({ ...values, updatedAt: new Date() })
    .where(
      and(eq(deliveries.eventId, eventId), eq(deliveries.status, 'sending')),
    )
    .returning({ id: deliveries.eventId });
  return rows.length === 1;
}
export function holdInterruptedSalesforceActivity() {
  return db
    .update(deliveries)
    .set({
      status: 'uncertain',
      errorCode: 'interrupted',
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(deliveries.status, 'sending'),
        lt(deliveries.updatedAt, new Date(Date.now() - 600_000)),
      ),
    );
}
