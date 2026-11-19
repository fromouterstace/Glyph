import { and, eq, gte, inArray, isNull, lt, lte, sql } from 'drizzle-orm';
import {
  db,
  glyphEvents as events,
  glyphMessages as messages,
  glyphSlackDeliveries as deliveries,
  glyphSlackSettings as settings,
  type SlackDelivery,
} from '@workspace/db';
import { withOwnerTransaction } from './owner-database';
import { slackActivityTypes } from './slack-policy';

export async function enqueueSlackActivity() {
  const rows = await db
    .select({ eventId: events.id, config: settings })
    .from(events)
    .innerJoin(messages, eq(messages.id, events.messageId))
    .innerJoin(settings, eq(settings.ownerId, messages.ownerId))
    .leftJoin(deliveries, eq(deliveries.eventId, events.id))
    .where(
      and(
        eq(settings.enabled, true),
        eq(events.automated, false),
        eq(messages.status, 'sent'),
        inArray(events.type, [...slackActivityTypes]),
        gte(events.occurredAt, settings.enabledSince),
        gte(events.occurredAt, new Date(Date.now() - 86400_000)),
        lte(events.occurredAt, new Date()),
        isNull(deliveries.eventId),
      ),
    )
    .orderBy(events.occurredAt, events.id)
    .limit(25);
  for (const row of rows) {
    await db
      .insert(deliveries)
      .values({
        eventId: row.eventId,
        consentId: row.config.consentId,
        teamId: row.config.teamId,
        channelId: row.config.channelId,
      })
      .onConflictDoNothing();
  }
}
export async function pendingSlackActivity() {
  return db
    .select({
      delivery: deliveries,
      event: events,
      message: messages,
      config: settings,
    })
    .from(deliveries)
    .innerJoin(events, eq(events.id, deliveries.eventId))
    .innerJoin(messages, eq(messages.id, events.messageId))
    .leftJoin(settings, eq(settings.ownerId, messages.ownerId))
    .where(
      and(eq(deliveries.status, 'pending'), lt(deliveries.nextAt, new Date())),
    )
    .orderBy(deliveries.nextAt, deliveries.eventId)
    .limit(25);
}
export function currentSlackConsent(
  delivery: SlackDelivery,
  config: typeof settings.$inferSelect | null | undefined,
  occurredAt: Date,
) {
  if (!(occurredAt instanceof Date) || !Number.isFinite(occurredAt.getTime()))
    return false;
  return (
    !!config?.enabled &&
    config.consentId === delivery.consentId &&
    config.teamId === delivery.teamId &&
    config.channelId === delivery.channelId &&
    occurredAt >= config.enabledSince &&
    occurredAt.getTime() >= Date.now() - 86400_000
  );
}
export async function deferSlackPreflight(eventId: string) {
  await db
    .update(deliveries)
    .set({
      nextAt: new Date(Date.now() + 60_000),
      errorCode: 'destination_unavailable',
      updatedAt: new Date(),
    })
    .where(
      and(eq(deliveries.eventId, eventId), eq(deliveries.status, 'pending')),
    );
}
export async function blockUnauthorizedSlackActivity(eventId: string) {
  await db
    .update(deliveries)
    .set({
      status: 'blocked',
      errorCode: 'admin_access_required',
      updatedAt: new Date(),
    })
    .where(
      and(eq(deliveries.eventId, eventId), eq(deliveries.status, 'pending')),
    );
}
export async function claimSlackActivity(
  delivery: SlackDelivery,
  ownerId: string,
) {
  return withOwnerTransaction(ownerId, async (tx) => {
    const [config] = await tx
      .select()
      .from(settings)
      .where(eq(settings.ownerId, ownerId))
      .for('update');
    const [owned] = await tx
      .select({
        id: events.id,
        automated: events.automated,
        type: events.type,
        occurredAt: events.occurredAt,
        status: messages.status,
      })
      .from(events)
      .innerJoin(messages, eq(messages.id, events.messageId))
      .where(
        and(eq(events.id, delivery.eventId), eq(messages.ownerId, ownerId)),
      );
    if (!owned) return false;
    const valid =
      currentSlackConsent(delivery, config, owned.occurredAt) &&
      !owned.automated &&
      owned.status === 'sent' &&
      slackActivityTypes.some((type) => type === owned.type);
    if (!config || !valid || delivery.attempts >= 8) {
      await tx
        .update(deliveries)
        .set({ status: 'suppressed', updatedAt: new Date() })
        .where(
          and(
            eq(deliveries.eventId, delivery.eventId),
            eq(deliveries.status, 'pending'),
          ),
        );
      return false;
    }
    const claimed = await tx
      .update(deliveries)
      .set({
        status: 'sending',
        attempts: sql`${deliveries.attempts} + 1`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(deliveries.eventId, delivery.eventId),
          eq(deliveries.status, 'pending'),
          eq(deliveries.consentId, config.consentId),
          lt(deliveries.attempts, 8),
        ),
      )
      .returning({ id: deliveries.eventId });
    return claimed.length === 1;
  });
}
export async function holdInterruptedSlackActivity() {
  await db
    .update(deliveries)
    .set({
      status: 'uncertain',
      errorCode: 'interrupted',
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(deliveries.status, 'sending'),
        lt(deliveries.updatedAt, new Date(Date.now() - 300_000)),
      ),
    );
}
export async function finishSlackActivity(
  eventId: string,
  values: Partial<typeof deliveries.$inferInsert>,
) {
  await db
    .update(deliveries)
    .set({ ...values, updatedAt: new Date() })
    .where(
      and(eq(deliveries.eventId, eventId), eq(deliveries.status, 'sending')),
    );
}
