import {
  and,
  count,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  lte,
  or,
  sql,
} from 'drizzle-orm';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  glyphCalendarBookingOffers,
  glyphEvents,
  glyphMessages,
} from '@workspace/db';
import { hashOAuthValue } from './gmail-oauth-config';
import { withOwnerTransaction } from './owner-database';

const PAGE_SIZE = 50;
const OFFSET_SCHEMA = z.number().int().min(0).max(100_000).optional();
const dateSchema = z.string().datetime({ offset: true }).optional();
const activitySchema = z
  .object({
    recipientEmail: z.string().trim().email().max(254).optional(),
    type: z.enum(['sent', 'open', 'click', 'reply']).optional(),
    since: dateSchema,
    until: dateSchema,
    offset: OFFSET_SCHEMA,
  })
  .refine(
    ({ since, until }) =>
      !since ||
      !until ||
      new Date(since).getTime() <= new Date(until).getTime(),
    { message: 'since must be earlier than or equal to until' },
  );
const bookingSchema = z
  .object({
    guestEmail: z.string().trim().email().max(254).optional(),
    since: dateSchema,
    until: dateSchema,
    offset: OFFSET_SCHEMA,
  })
  .refine(
    ({ since, until }) =>
      !since ||
      !until ||
      new Date(since).getTime() <= new Date(until).getTime(),
    { message: 'since must be earlier than or equal to until' },
  );

const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

function pageResult(value: unknown) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(value) }],
  };
}

function safeRead<T>(
  handler: (input: T) => Promise<ReturnType<typeof pageResult>>,
) {
  return async (input: T) => {
    try {
      return await handler(input);
    } catch {
      return {
        isError: true,
        content: [
          {
            type: 'text' as const,
            text: 'Glyph could not complete this read. Try again shortly.',
          },
        ],
      };
    }
  };
}

function singleRecipient(
  primary: string,
  to: string[],
  cc: string[],
  bcc: string[],
) {
  const recipients = [
    ...new Set(
      [primary, ...to, ...cc, ...bcc].map((email) => email.toLowerCase()),
    ),
  ];
  return recipients.length === 1 ? recipients[0] : null;
}

export function registerGlyphActivityMcpTools(
  server: McpServer,
  userId: string,
) {
  server.registerTool(
    'search_my_email_activity',
    {
      title: 'Search my email activity',
      annotations: READ_ONLY,
      description:
        'Read event metadata for sent messages owned by the authenticated Glyph account. Filter by exact recipient email, event type and time range. Returns no message body, subject, clicked URL, or credentials. Opens and clicks are approximate signals; events on multi-recipient messages are not attributed to one person.',
      inputSchema: activitySchema,
    },
    safeRead(async ({ recipientEmail, type, since, until, offset = 0 }) =>
      withOwnerTransaction(userId, async (tx) => {
        const normalizedEmail = recipientEmail?.toLowerCase();
        const predicates = [
          eq(glyphMessages.ownerId, userId),
          eq(glyphMessages.status, 'sent'),
          isNull(glyphMessages.archivedAt),
          inArray(glyphEvents.type, ['sent', 'open', 'click', 'reply']),
          type ? eq(glyphEvents.type, type) : undefined,
          since ? gte(glyphEvents.occurredAt, new Date(since)) : undefined,
          until ? lte(glyphEvents.occurredAt, new Date(until)) : undefined,
          normalizedEmail
            ? or(
                eq(glyphMessages.recipientEmail, normalizedEmail),
                sql`${normalizedEmail} = ANY(${glyphMessages.toEmails})`,
                sql`${normalizedEmail} = ANY(${glyphMessages.ccEmails})`,
                sql`${normalizedEmail} = ANY(${glyphMessages.bccEmails})`,
              )
            : undefined,
        ].filter((predicate): predicate is NonNullable<typeof predicate> =>
          Boolean(predicate),
        );
        const where = and(...predicates);
        const [totalRow] = await tx
          .select({ total: count() })
          .from(glyphEvents)
          .innerJoin(glyphMessages, eq(glyphEvents.messageId, glyphMessages.id))
          .where(where);
        const rows = await tx
          .select({
            id: glyphEvents.id,
            messageId: glyphMessages.id,
            type: glyphEvents.type,
            occurredAt: glyphEvents.occurredAt,
            automated: glyphEvents.automated,
            source: glyphEvents.source,
            recipientEmail: glyphMessages.recipientEmail,
            toEmails: glyphMessages.toEmails,
            ccEmails: glyphMessages.ccEmails,
            bccEmails: glyphMessages.bccEmails,
          })
          .from(glyphEvents)
          .innerJoin(glyphMessages, eq(glyphEvents.messageId, glyphMessages.id))
          .where(where)
          .orderBy(desc(glyphEvents.occurredAt), desc(glyphEvents.id))
          .limit(PAGE_SIZE)
          .offset(offset);
        return pageResult({
          total: totalRow?.total ?? 0,
          offset,
          limit: PAGE_SIZE,
          items: rows.map((event) => {
            const recipientEmail = singleRecipient(
              event.recipientEmail,
              event.toEmails,
              event.ccEmails,
              event.bccEmails,
            );
            return {
              id: event.id,
              messageId: event.messageId,
              type: event.type,
              occurredAt: event.occurredAt.toISOString(),
              automated: event.automated,
              source: event.source.slice(0, 80),
              recipientEmail,
              recipientAttribution: recipientEmail
                ? 'single_recipient'
                : 'ambiguous',
              signalConfidence:
                event.type === 'open' || event.type === 'click'
                  ? 'approximate'
                  : 'recorded',
            };
          }),
        });
      }),
    ),
  );

  server.registerTool(
    'search_my_booked_meetings',
    {
      title: 'Search my booked meetings',
      annotations: READ_ONLY,
      description:
        'Read confirmed bookings belonging to the authenticated Glyph account. Filter by exact guest email and booking time range. Returns time, duration and timezone only; guest email is included only when the same exact email was provided as a filter. Does not expose Google event IDs or booking credentials.',
      inputSchema: bookingSchema,
    },
    safeRead(async ({ guestEmail, since, until, offset = 0 }) =>
      withOwnerTransaction(userId, async (tx) => {
        const normalizedEmail = guestEmail?.toLowerCase();
        const predicates = [
          eq(glyphCalendarBookingOffers.ownerId, userId),
          eq(glyphCalendarBookingOffers.state, 'booked'),
          since
            ? gte(glyphCalendarBookingOffers.bookedAt, new Date(since))
            : undefined,
          until
            ? lte(glyphCalendarBookingOffers.bookedAt, new Date(until))
            : undefined,
          normalizedEmail
            ? eq(
                glyphCalendarBookingOffers.guestEmailHash,
                hashOAuthValue(normalizedEmail),
              )
            : undefined,
        ].filter((predicate): predicate is NonNullable<typeof predicate> =>
          Boolean(predicate),
        );
        const where = and(...predicates);
        const [totalRow] = await tx
          .select({ total: count() })
          .from(glyphCalendarBookingOffers)
          .where(where);
        const rows = await tx
          .select({
            id: glyphCalendarBookingOffers.id,
            bookedAt: glyphCalendarBookingOffers.bookedAt,
            bookedStart: glyphCalendarBookingOffers.bookedStart,
            bookedEnd: glyphCalendarBookingOffers.bookedEnd,
            timezone: glyphCalendarBookingOffers.timezone,
            durationMinutes: glyphCalendarBookingOffers.durationMinutes,
          })
          .from(glyphCalendarBookingOffers)
          .where(where)
          .orderBy(
            desc(glyphCalendarBookingOffers.bookedAt),
            desc(glyphCalendarBookingOffers.id),
          )
          .limit(PAGE_SIZE)
          .offset(offset);
        return pageResult({
          total: totalRow?.total ?? 0,
          offset,
          limit: PAGE_SIZE,
          items: rows.map((booking) => ({
            id: booking.id,
            bookedAt: booking.bookedAt?.toISOString() ?? null,
            startsAt: booking.bookedStart?.toISOString() ?? null,
            endsAt: booking.bookedEnd?.toISOString() ?? null,
            timezone: booking.timezone,
            durationMinutes: booking.durationMinutes,
            guestEmail: normalizedEmail ?? null,
          })),
        });
      }),
    ),
  );
}
