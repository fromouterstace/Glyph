import type { GlyphMessage, GlyphEvent } from '@workspace/db';
import { recipientGroups } from './native-verification';

export type MessageSignalSummary = {
  opens: number;
  clicks: number;
  replies: number;
  lastActivityAt: Date | string | null;
};

function isoTimestamp(value: Date | string | null) {
  if (value === null) return null;
  return value instanceof Date
    ? value.toISOString()
    : new Date(value).toISOString();
}

export function publicMessage(
  message: GlyphMessage,
  summary: MessageSignalSummary,
) {
  const groups = recipientGroups(message);
  const count = new Set(Object.values(groups).flat()).size;
  return {
    id: message.id,
    recipientEmail: message.recipientEmail,
    recipientName:
      count > 1
        ? `Shared message (${count} recipients)`
        : message.recipientName,
    toEmails: groups.to,
    ccEmails: groups.cc,
    bccEmails: groups.bcc,
    subject: message.subject,
    body: message.body,
    bodyHtml: message.bodyHtml ?? null,
    attachments: message.attachments ?? [],
    trackOpens: message.trackOpens,
    trackClicks: message.trackClicks,
    status: message.status as
      'draft' | 'sent' | 'sending' | 'failed' | 'uncertain',
    createdAt: message.createdAt.toISOString(),
    sentAt: message.sentAt?.toISOString() ?? null,
    opens: summary.opens,
    clicks: summary.clicks,
    replies: summary.replies,
    lastActivityAt: isoTimestamp(summary.lastActivityAt),
    deliverySource: message.deliverySource as 'web' | 'gmail' | 'import',
  };
}

export function publicEvent(event: GlyphEvent, message: GlyphMessage) {
  const groups = recipientGroups(message);
  const count = new Set(Object.values(groups).flat()).size;
  const visibleRecipient = groups.to[0] ?? groups.cc[0];
  return {
    id: event.id,
    messageId: message.id,
    recipientName:
      count > 1
        ? `Shared message (${count} recipients)`
        : visibleRecipient
          ? message.recipientName
          : 'Bcc message',
    recipientEmail: visibleRecipient ?? '',
    subject: message.subject,
    type: event.type as 'sent' | 'open' | 'click' | 'reply',
    occurredAt: event.occurredAt.toISOString(),
    url: event.url,
    automated: event.automated,
    source: event.source,
    read: event.read,
  };
}
