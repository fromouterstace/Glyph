import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { glyphEvents, glyphMessages } from '@workspace/db';
import { withOwnerTransaction } from './owner-database';
import type { MessageSignalSummary } from './message-presentation';

export const EMPTY_SIGNALS: MessageSignalSummary = {
  opens: 0,
  clicks: 0,
  replies: 0,
  lastActivityAt: null,
};

/** One bounded aggregation per displayed page, never one query per message. */
export async function messageSignalSummaries(
  ownerId: string,
  messageIds: string[],
) {
  if (!messageIds.length) return new Map<string, MessageSignalSummary>();
  const rows = await withOwnerTransaction(ownerId, (database) =>
    database
      .select({
        messageId: glyphEvents.messageId,
        opens: sql<number>`count(*) filter (where ${glyphEvents.type} = 'open' and ${glyphEvents.automated} = false)::int`,
        clicks: sql<number>`count(*) filter (where ${glyphEvents.type} = 'click' and ${glyphEvents.automated} = false)::int`,
        replies: sql<number>`count(*) filter (where ${glyphEvents.type} = 'reply' and ${glyphEvents.automated} = false)::int`,
        lastActivityAt: sql<
          Date | string | null
        >`max(${glyphEvents.occurredAt})`,
      })
      .from(glyphEvents)
      .innerJoin(glyphMessages, eq(glyphMessages.id, glyphEvents.messageId))
      .where(
        and(
          eq(glyphMessages.ownerId, ownerId),
          isNull(glyphMessages.archivedAt),
          inArray(glyphEvents.messageId, messageIds),
        ),
      )
      .groupBy(glyphEvents.messageId),
  );
  return new Map(rows.map((row) => [row.messageId, row]));
}

export async function messageSignalSummary(ownerId: string, messageId: string) {
  return (
    (await messageSignalSummaries(ownerId, [messageId])).get(messageId) ??
    EMPTY_SIGNALS
  );
}
