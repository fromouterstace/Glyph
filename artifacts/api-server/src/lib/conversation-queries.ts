import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNull,
  sql,
  type SQL,
} from 'drizzle-orm';
import { glyphMessages, glyphMessageThreads } from '@workspace/db';
import { withOwnerTransaction } from './owner-database';
import { publicMessage } from './message-presentation';
import {
  EMPTY_SIGNALS,
  messageSignalSummaries,
} from './message-signal-queries';

const key = sql<string>`coalesce(${glyphMessageThreads.conversationId}, ${glyphMessages.id})`;
const time = sql<Date>`coalesce(${glyphMessages.sentAt}, ${glyphMessages.createdAt})`;
const join = eq(glyphMessages.id, glyphMessageThreads.messageId);
const owned = (ownerId: string) =>
  and(eq(glyphMessages.ownerId, ownerId), isNull(glyphMessages.archivedAt))!;

export async function listConversationHeads(
  ownerId: string,
  match: SQL,
  limit: number,
  offset: number,
) {
  return withOwnerTransaction(ownerId, async (db) => {
    // Filter membership first, not the displayed representative; never group only a page.
    const matching = db
      .selectDistinct({ key })
      .from(glyphMessages)
      .leftJoin(glyphMessageThreads, join)
      .where(and(owned(ownerId), match));
    const [{ total = 0 } = {}] = await db
      .select({ total: sql<number>`count(distinct ${key})::int` })
      .from(glyphMessages)
      .leftJoin(glyphMessageThreads, join)
      .where(and(owned(ownerId), inArray(key, matching)));
    const groups = await db
      .select({
        conversationId: key,
        count: sql<number>`count(*)::int`,
        lastCommunicationAt: sql<string>`max(${time})`,
        id: sql<string>`(array_agg(${glyphMessages.id} order by ${time} desc, ${glyphMessages.id} desc))[1]`,
      })
      .from(glyphMessages)
      .leftJoin(glyphMessageThreads, join)
      .where(and(owned(ownerId), inArray(key, matching)))
      .groupBy(key)
      .orderBy(desc(sql`max(${time})`), desc(key))
      .limit(limit)
      .offset(offset);
    const rows = groups.length
      ? await db
          .select({
            message: glyphMessages,
            senderEmail: glyphMessageThreads.senderEmail,
          })
          .from(glyphMessages)
          .leftJoin(glyphMessageThreads, join)
          .where(
            and(
              owned(ownerId),
              inArray(
                glyphMessages.id,
                groups.map((group) => group.id),
              ),
            ),
          )
      : [];
    const byId = new Map(rows.map((row) => [row.message.id, row]));
    const summaries = await messageSignalSummaries(
      ownerId,
      rows.map((row) => row.message.id),
    );
    const items = groups.map((group) => {
      const row = byId.get(group.id)!;
      return {
        ...publicMessage(
          row.message,
          summaries.get(row.message.id) ?? EMPTY_SIGNALS,
        ),
        conversationId: group.conversationId,
        conversationMessageCount: group.count,
        lastCommunicationAt: new Date(group.lastCommunicationAt).toISOString(),
        senderEmail: row.senderEmail ?? '',
      };
    });
    return {
      items,
      pagination: {
        limit,
        offset,
        total,
        hasMore: offset + items.length < total,
      },
    };
  });
}

export async function getConversationMessages(
  ownerId: string,
  id: string,
  offset: number,
) {
  return withOwnerTransaction(ownerId, async (db) => {
    const [anchor] = await db
      .select({ key })
      .from(glyphMessages)
      .leftJoin(glyphMessageThreads, join)
      .where(and(owned(ownerId), eq(glyphMessages.id, id)));
    if (!anchor) return null;
    const where = and(owned(ownerId), eq(key, anchor.key));
    const [{ total }] = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(glyphMessages)
      .leftJoin(glyphMessageThreads, join)
      .where(where);
    const rows = await db
      .select({
        message: glyphMessages,
        senderEmail: glyphMessageThreads.senderEmail,
      })
      .from(glyphMessages)
      .leftJoin(glyphMessageThreads, join)
      .where(where)
      .orderBy(asc(time), asc(glyphMessages.id))
      .limit(50)
      .offset(offset);
    const summaries = await messageSignalSummaries(
      ownerId,
      rows.map((row) => row.message.id),
    );
    const items = rows.map(({ message, senderEmail }) => ({
      ...publicMessage(message, summaries.get(message.id) ?? EMPTY_SIGNALS),
      conversationId: anchor.key,
      conversationMessageCount: total,
      senderEmail: senderEmail ?? '',
    }));
    return {
      items,
      pagination: {
        limit: 50,
        offset,
        total,
        hasMore: offset + items.length < total,
      },
    };
  });
}

export async function conversationIdentity(ownerId: string, id: string) {
  return withOwnerTransaction(ownerId, async (db) => {
    const [row] = await db
      .select({
        conversationId: key,
        senderEmail: glyphMessageThreads.senderEmail,
        referenceIds: glyphMessageThreads.referenceIds,
      })
      .from(glyphMessages)
      .leftJoin(glyphMessageThreads, join)
      .where(and(owned(ownerId), eq(glyphMessages.id, id)))
      .limit(1);
    return row
      ? {
          conversationId: row.conversationId,
          senderEmail: row.senderEmail ?? '',
          isReply: Boolean(row.referenceIds?.length),
        }
      : {};
  });
}
