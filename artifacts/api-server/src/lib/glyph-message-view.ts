import { and, eq, isNull } from 'drizzle-orm';
import { glyphMessages } from '@workspace/db';
import { withOwnerTransaction } from './owner-database';
import { conversationIdentity } from './conversation-queries';
import { messageSignalSummary } from './glyph-queries';
import { publicMessage } from './message-presentation';

export async function ownMessage(ownerId: string, id: string) {
  return withOwnerTransaction(ownerId, async (db) => {
    const [row] = await db
      .select()
      .from(glyphMessages)
      .where(
        and(
          eq(glyphMessages.id, id),
          eq(glyphMessages.ownerId, ownerId),
          isNull(glyphMessages.archivedAt),
        ),
      );
    return row;
  });
}

export async function responseMessage(id: string, ownerId: string) {
  const message = await ownMessage(ownerId, id);
  if (!message) throw new Error('Message not found');
  return {
    ...publicMessage(message, await messageSignalSummary(ownerId, id)),
    ...(await conversationIdentity(ownerId, id)),
  };
}
