/**
 * Detailed card for one open, click or reply, at the app owner's request. It
 * names the recipients and subject; it never carries the message body, tracking
 * tokens or link query strings.
 */
import { and, desc, eq } from 'drizzle-orm';
import {
  db,
  glyphEventClassifications as verdicts,
  glyphEventTelemetry as telemetry,
  glyphEvents,
  glyphGmailConnections,
  glyphMessages,
} from '@workspace/db';
import { discordActivityText } from './discord-provider';
import { discordReport, quoted } from './discord-report';
import { openValue } from './tracking-secrets';

type Event = typeof glyphEvents.$inferSelect;
type Message = typeof glyphMessages.$inferSelect;

const titles: Record<string, string> = {
  open: 'Email opened (pixel load)',
  click: 'Tracked link requested',
  reply: 'Reply received',
};

/** Link destination without credentials, query or fragment. */
function destination(value: string | null) {
  if (!value || !URL.canParse(value)) return null;
  const url = new URL(value);
  return `${url.origin}${url.pathname}`;
}

const people = (values: string[]) =>
  values.length ? quoted(values.join(', '), 600) : null;

async function technical(eventId: string) {
  const [detail] = await db
    .select()
    .from(telemetry)
    .where(eq(telemetry.eventId, eventId));
  const [verdict] = await db
    .select()
    .from(verdicts)
    .where(and(eq(verdicts.eventId, eventId)))
    .orderBy(desc(verdicts.version))
    .limit(1);
  return { detail, verdict };
}

function deviceLines(
  eventId: string,
  { detail, verdict }: Awaited<ReturnType<typeof technical>>,
) {
  const lines: string[] = [];
  if (verdict)
    lines.push(
      `**Classification:** ${verdict.classification} (${verdict.confidence}/100) — ${verdict.reasons.join('; ')}`,
    );
  if (!detail) return lines;
  const live = detail.expiresAt !== null && detail.expiresAt > new Date();
  const reveal = (sealed: string | null) =>
    (live ? openValue(sealed, eventId) : null) ?? '';
  lines.push(
    `**IP:** ${quoted(reveal(detail.ipCiphertext), 45)}`,
    `**Network:** ${quoted(detail.networkProvider ?? '')} · ${detail.networkType} · ASN ${detail.asn ?? 'unknown'}`,
    `**Device:** ${quoted(reveal(detail.userAgentCiphertext))}`,
    `**Seconds after send:** ${detail.elapsedSeconds ?? 'unknown'}`,
  );
  return lines;
}

async function senderOf(ownerId: string) {
  const [connection] = await db
    .select({ email: glyphGmailConnections.email })
    .from(glyphGmailConnections)
    .where(eq(glyphGmailConnections.ownerId, ownerId));
  return connection?.email ?? 'unavailable';
}

function messageLines(message: Message, sender: string) {
  const to = [...new Set([message.recipientEmail, ...message.toEmails])];
  return [
    ['Subject', quoted(message.subject, 300)],
    ['Recipient name', quoted(message.recipientName ?? '')],
    ['To', people(to.filter(Boolean))],
    ['Cc', people(message.ccEmails)],
    ['Bcc', people(message.bccEmails)],
    ['From', quoted(sender)],
    ['Sent', message.sentAt?.toISOString() ?? null],
  ].flatMap(([name, value]) => (value ? [`**${name}:** ${value}`] : []));
}

export async function discordActivityCard(event: Event, message: Message) {
  const link = destination(event.url);
  const [card] = discordReport({
    monitor: 'Glyph Activity',
    channel: 'glyph',
    severity: 'INFO',
    title: titles[event.type] ?? 'Email activity',
    lines: [
      ...messageLines(message, await senderOf(message.ownerId)),
      ...(link ? [`**Link:** ${quoted(link, 500)}`] : []),
      `**Source:** ${event.source}`,
      ...deviceLines(event.id, await technical(event.id)),
      `_${discordActivityText(event)}_`,
    ],
    fields: [
      ['Event', event.type],
      ['Account', message.ownerId],
      ['Email ID', message.id],
    ],
  });
  return card;
}
