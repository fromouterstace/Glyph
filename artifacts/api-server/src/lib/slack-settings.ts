import { randomUUID } from 'node:crypto';
import { and, count, eq, sql } from 'drizzle-orm';
import {
  glyphEvents,
  glyphMessages,
  glyphSlackDeliveries,
  glyphSlackSettings,
} from '@workspace/db';
import { withOwnerTransaction } from './owner-database';
import {
  resolveSlackDestination,
  SlackError,
  slackChannelName,
  type SlackDestination,
} from './slack-provider';

export function slackSettingsState(ownerId: string) {
  return withOwnerTransaction(ownerId, async (tx) => {
    const [config] = await tx
      .select()
      .from(glyphSlackSettings)
      .where(eq(glyphSlackSettings.ownerId, ownerId));
    const rows = await tx
      .select({ status: glyphSlackDeliveries.status, n: count() })
      .from(glyphSlackDeliveries)
      .innerJoin(glyphEvents, eq(glyphEvents.id, glyphSlackDeliveries.eventId))
      .innerJoin(glyphMessages, eq(glyphMessages.id, glyphEvents.messageId))
      .where(eq(glyphMessages.ownerId, ownerId))
      .groupBy(glyphSlackDeliveries.status);
    return {
      enabled: config?.enabled ?? false,
      configured: !!config,
      channel: slackChannelName,
      workerEnabled: process.env.NODE_ENV === 'production',
      counts: Object.fromEntries(rows.map((r) => [r.status, r.n])),
    };
  });
}
export async function updateSlackSubscription(
  ownerId: string,
  enabled: boolean,
) {
  // Disabling must remain possible even if Slack is disconnected or unavailable.
  const destination: SlackDestination | null = enabled
    ? await resolveSlackDestination()
    : null;
  await withOwnerTransaction(ownerId, async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext('glyph-slack-settings'), hashtext(${ownerId}))`,
    );
    const [current] = await tx
      .select()
      .from(glyphSlackSettings)
      .where(eq(glyphSlackSettings.ownerId, ownerId))
      .for('update');
    if (!enabled) {
      await tx
        .update(glyphSlackSettings)
        .set({ enabled: false, updatedAt: new Date() })
        .where(eq(glyphSlackSettings.ownerId, ownerId));
      return;
    }
    if (!destination)
      throw new Error('Slack destination verification required');
    if (
      current &&
      (current.teamId !== destination.teamId ||
        current.channelId !== destination.channelId)
    )
      throw new SlackError('destination_changed');
    if (
      current?.enabled &&
      current.teamId === destination.teamId &&
      current.channelId === destination.channelId
    )
      return;
    const values = {
      enabled: true,
      enabledSince: new Date(),
      consentId: randomUUID(),
      teamId: destination.teamId,
      channelId: destination.channelId,
      updatedAt: new Date(),
    };
    await tx
      .insert(glyphSlackSettings)
      .values({ ownerId, ...values })
      .onConflictDoUpdate({ target: glyphSlackSettings.ownerId, set: values });
    // A new consent generation never replays a prior subscription's queue.
    await tx
      .update(glyphSlackDeliveries)
      .set({ status: 'suppressed', updatedAt: new Date() })
      .where(
        and(
          eq(glyphSlackDeliveries.status, 'pending'),
          sql`${glyphSlackDeliveries.eventId} IN (
        SELECT e.id FROM glyph_events e JOIN glyph_messages m ON m.id=e.message_id WHERE m.owner_id=${ownerId}
      )`,
        ),
      );
  });
  return slackSettingsState(ownerId);
}
