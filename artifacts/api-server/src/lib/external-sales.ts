import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { glyphMessages, glyphContacts, glyphEvents } from '@workspace/db';
import { withOwnerTransaction } from './owner-database';

// An explicit projection, not a generic SQL/URL proxy. Never spread message rows:
// bodies, Bcc lists, tracking tokens and private object paths are out of scope.
export function externalSales(ownerId: string, offset: number) {
  return withOwnerTransaction(ownerId, async (tx) => {
    const messages = await tx
      .select({
        id: glyphMessages.id,
        subject: glyphMessages.subject,
        recipientEmail: glyphMessages.recipientEmail,
        status: glyphMessages.status,
        sentAt: glyphMessages.sentAt,
      })
      .from(glyphMessages)
      .where(
        and(
          eq(glyphMessages.ownerId, ownerId),
          isNull(glyphMessages.archivedAt),
        ),
      )
      .orderBy(desc(glyphMessages.createdAt), glyphMessages.id)
      .limit(50)
      .offset(offset);
    const contacts = await tx
      .select({
        id: glyphContacts.id,
        firstName: glyphContacts.firstName,
        lastName: glyphContacts.lastName,
        email: glyphContacts.email,
        emailSuffix: glyphContacts.emailSuffix,
      })
      .from(glyphContacts)
      .where(eq(glyphContacts.ownerId, ownerId))
      .orderBy(sql`lower(${glyphContacts.email})`, glyphContacts.id)
      .limit(50)
      .offset(offset);
    const activities = await tx
      .select({
        id: glyphEvents.id,
        messageId: glyphEvents.messageId,
        type: glyphEvents.type,
        occurredAt: glyphEvents.occurredAt,
        automated: glyphEvents.automated,
      })
      .from(glyphEvents)
      .innerJoin(glyphMessages, eq(glyphEvents.messageId, glyphMessages.id))
      .where(
        and(
          eq(glyphMessages.ownerId, ownerId),
          isNull(glyphMessages.archivedAt),
        ),
      )
      .orderBy(desc(glyphEvents.occurredAt), glyphEvents.id)
      .limit(50)
      .offset(offset);
    return {
      offset,
      limit: 50,
      messages: messages.map((row) => ({
        ...row,
        sentAt: row.sentAt?.toISOString() ?? null,
      })),
      contacts,
      activities: activities.map((row) => ({
        ...row,
        occurredAt: row.occurredAt.toISOString(),
      })),
    };
  });
}
