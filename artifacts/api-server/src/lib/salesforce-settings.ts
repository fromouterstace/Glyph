import { randomUUID } from 'node:crypto';
import { and, count, desc, eq, sql } from 'drizzle-orm';
import {
  glyphSalesforceSettings as settings,
  glyphSalesforceDeliveries as deliveries,
  glyphEvents as events,
  glyphMessages as messages,
} from '@workspace/db';
import { withOwnerTransaction } from './owner-database';
import { SalesforceError, verifySalesforceAccess } from './salesforce-provider';

export function salesforceSettingsState(ownerId: string) {
  return withOwnerTransaction(ownerId, async (tx) => {
    const [config] = await tx
      .select()
      .from(settings)
      .where(eq(settings.ownerId, ownerId));
    const predicate = eq(messages.ownerId, ownerId);
    const joined = () =>
      tx
        .select()
        .from(deliveries)
        .innerJoin(events, eq(events.id, deliveries.eventId))
        .innerJoin(messages, eq(messages.id, events.messageId))
        .where(predicate);
    const rows = await tx
      .select({ status: deliveries.status, n: count() })
      .from(deliveries)
      .innerJoin(events, eq(events.id, deliveries.eventId))
      .innerJoin(messages, eq(messages.id, events.messageId))
      .where(predicate)
      .groupBy(deliveries.status);
    const recent = await joined()
      .orderBy(desc(deliveries.updatedAt), deliveries.eventId)
      .limit(10);
    return {
      enabled: config?.enabled ?? false,
      configured: !!config,
      workerEnabled: process.env.NODE_ENV === 'production',
      counts: Object.fromEntries(rows.map((r) => [r.status, r.n])),
      recent: recent.map(({ glyph_salesforce_deliveries: row }) => ({
        eventId: row.eventId,
        status: row.status,
        errorCode: row.errorCode,
        confirmedTasks: row.targets?.filter((t) => !!t.taskId).length ?? 0,
        updatedAt: row.updatedAt.toISOString(),
      })),
    };
  });
}
export async function updateSalesforceSubscription(
  ownerId: string,
  enabled: boolean,
) {
  // Emergency opt-out never requires a healthy Salesforce connection.
  const identity = enabled ? await verifySalesforceAccess() : null;
  await withOwnerTransaction(ownerId, async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext('glyph-salesforce-settings'),hashtext(${ownerId}))`,
    );
    const [current] = await tx
      .select()
      .from(settings)
      .where(eq(settings.ownerId, ownerId))
      .for('update');
    if (!enabled) {
      await tx
        .update(settings)
        .set({ enabled: false, updatedAt: new Date() })
        .where(eq(settings.ownerId, ownerId));
      return;
    }
    if (!identity) throw new SalesforceError('identity_unavailable');
    if (
      current &&
      (current.organizationId !== identity.organizationId ||
        current.userId !== identity.userId)
    )
      throw new SalesforceError('connection_changed');
    if (current?.enabled) return;
    const values = {
      enabled: true,
      enabledSince: new Date(),
      consentId: randomUUID(),
      ...identity,
      updatedAt: new Date(),
    };
    await tx
      .insert(settings)
      .values({ ownerId, ...values })
      .onConflictDoUpdate({ target: settings.ownerId, set: values });
    await tx
      .update(deliveries)
      .set({ status: 'suppressed', updatedAt: new Date() })
      .where(
        and(
          eq(deliveries.status, 'pending'),
          sql`${deliveries.eventId} IN (SELECT e.id FROM glyph_events e JOIN glyph_messages m ON m.id=e.message_id WHERE m.owner_id=${ownerId})`,
        ),
      );
  });
  return salesforceSettingsState(ownerId);
}
