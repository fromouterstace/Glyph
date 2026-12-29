import { and, eq, lt, lte, sql } from 'drizzle-orm';
import {
  db,
  glyphDiscordDeliveries as deliveries,
  glyphEvents as events,
  glyphMessages as messages,
} from '@workspace/db';
import { discordWebhookUrl } from './discord-provider';
import { logger, logSafeError } from './logger';

const activityTypes = ['open', 'click', 'reply'] as const;
const eventLifetimeMs = 24 * 60 * 60 * 1000;

function claimDecision(
  row: NonNullable<Awaited<ReturnType<typeof pendingDiscordActivity>>[number]>,
  now: Date,
) {
  const eventAt = row.event.occurredAt;
  if (
    row.message.archivedAt ||
    row.event.automated ||
    !activityTypes.some((type) => type === row.event.type) ||
    !(eventAt instanceof Date) ||
    !Number.isFinite(eventAt.getTime()) ||
    eventAt.getTime() < now.getTime() - eventLifetimeMs
  )
    return 'suppress';
  if (
    eventAt > now ||
    row.message.status === 'sending' ||
    row.message.status === 'uncertain'
  )
    return 'wait';
  if (row.message.status !== 'sent' || row.delivery.attempts >= 3)
    return 'suppress';
  return 'ready';
}

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** A savepoint keeps a queue failure from rolling back the recorded signal. */
export async function queueDiscordActivity(tx: Transaction, eventId: string) {
  try {
    await tx.transaction(async (savepoint) => {
      await savepoint
        .insert(deliveries)
        .values({ eventId })
        .onConflictDoNothing();
    });
  } catch (error) {
    logSafeError(logger, error, 'Discord activity was not queued', 'warn');
  }
}

export async function pendingDiscordActivity() {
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

export async function claimDiscordActivity(eventId: string) {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({
        delivery: deliveries,
        event: events,
        message: messages,
      })
      .from(deliveries)
      .innerJoin(events, eq(events.id, deliveries.eventId))
      .innerJoin(messages, eq(messages.id, events.messageId))
      .where(
        and(
          eq(deliveries.eventId, eventId),
          eq(deliveries.status, 'pending'),
          lte(deliveries.nextAt, new Date()),
        ),
      )
      .for('update');
    if (!row || !discordWebhookUrl()) return false;

    const now = new Date();
    const decision = claimDecision(row, now);
    if (decision === 'suppress') {
      await tx
        .update(deliveries)
        .set({ status: 'suppressed', errorCode: 'ineligible', updatedAt: now })
        .where(eq(deliveries.eventId, eventId));
      return false;
    }
    if (decision === 'wait') {
      await tx
        .update(deliveries)
        .set({
          nextAt: new Date(now.getTime() + 60_000),
          updatedAt: now,
        })
        .where(eq(deliveries.eventId, eventId));
      return false;
    }

    const claimed = await tx
      .update(deliveries)
      .set({
        status: 'sending',
        attempts: sql`${deliveries.attempts} + 1`,
        updatedAt: now,
      })
      .where(
        and(
          eq(deliveries.eventId, eventId),
          eq(deliveries.status, 'pending'),
          lt(deliveries.attempts, 3),
        ),
      )
      .returning({ eventId: deliveries.eventId });
    return claimed.length === 1;
  });
}

export async function holdInterruptedDiscordActivity() {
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

export async function finishDiscordActivity(
  eventId: string,
  result:
    | { kind: 'sent' }
    | { kind: 'rate_limited'; retryAfterMs: number; attempts: number }
    | { kind: 'blocked' }
    | { kind: 'uncertain' },
) {
  const now = new Date();
  const state =
    result.kind === 'sent'
      ? { status: 'sent', errorCode: null }
      : result.kind === 'rate_limited'
        ? result.attempts < 3
          ? {
              status: 'pending',
              errorCode: 'rate_limited',
              nextAt: new Date(now.getTime() + result.retryAfterMs),
            }
          : { status: 'blocked', errorCode: 'rate_limited' }
        : result.kind === 'blocked'
          ? { status: 'blocked', errorCode: 'provider_rejected' }
          : { status: 'uncertain', errorCode: 'outcome_unknown' };
  await db
    .update(deliveries)
    .set({ ...state, updatedAt: now })
    .where(
      and(eq(deliveries.eventId, eventId), eq(deliveries.status, 'sending')),
    );
}
