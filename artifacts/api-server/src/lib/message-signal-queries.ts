import { inArray, sql } from 'drizzle-orm';
import { db, glyphEvents } from '@workspace/db';
import type { MessageSignalSummary } from './message-presentation';

export const EMPTY_SIGNALS: MessageSignalSummary = {
  opens: 0,
  clicks: 0,
  replies: 0,
  lastActivityAt: null,
};

/** One bounded aggregation per displayed page, never one query per message. */
export async function messageSignalSummaries(messageIds: string[]) {
  if (!messageIds.length) return new Map<string, MessageSignalSummary>();
  const rows = await db
    .select({
      messageId: glyphEvents.messageId,
      opens: sql<number>`count(*) filter (where ${glyphEvents.type} = 'open' and ${glyphEvents.automated} = false)::int`,
      clicks: sql<number>`count(*) filter (where ${glyphEvents.type} = 'click' and ${glyphEvents.automated} = false)::int`,
      replies: sql<number>`count(*) filter (where ${glyphEvents.type} = 'reply' and ${glyphEvents.automated} = false)::int`,
      lastActivityAt: sql<Date | string | null>`max(${glyphEvents.occurredAt})`,
    })
    .from(glyphEvents)
    .where(inArray(glyphEvents.messageId, messageIds))
    .groupBy(glyphEvents.messageId);
  return new Map(rows.map((row) => [row.messageId, row]));
}

export async function messageSignalSummary(messageId: string) {
  return (
    (await messageSignalSummaries([messageId])).get(messageId) ?? EMPTY_SIGNALS
  );
}
