import type { SalesforceTarget } from './salesforce-provider';

export const salesforceActivityTypes = [
  'sent',
  'open',
  'click',
  'reply',
] as const;
export function salesforceActivity(
  event: { id: string; type: string; occurredAt: Date },
  message: { subject: string; recipientEmail: string },
  target: SalesforceTarget,
) {
  const names: Record<string, string> = {
    sent: 'Sent email confirmed',
    open: 'Pixel-load signal',
    click: 'Tracked-link request',
    reply: 'Reply detected',
  };
  const clean = (s: string, max: number) =>
    Array.from(s.slice(0, max))
      .map((c) => (c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127 ? ' ' : c))
      .join('');
  return {
    WhoId: target.whoId,
    ...(target.whatId ? { WhatId: target.whatId } : {}),
    Subject: `Glyph: ${names[event.type] ?? 'Activity'}`,
    Status: 'Completed',
    ActivityDate: event.occurredAt.toISOString().slice(0, 10),
    Description: [
      `Glyph event: ${event.id}`,
      `Subject: ${clean(message.subject, 998)}`,
      `Addressed to: ${clean(message.recipientEmail, 254)}`,
      `Recorded time: ${event.occurredAt.toISOString()}`,
      event.type === 'open' || event.type === 'click'
        ? 'Approximate signal, not proof of human engagement or recipient identity. Proxies, scanners and forwarding affect tracking.'
        : event.type === 'reply'
          ? 'Reply matched by message references; may be from any thread participant.'
          : 'Confirmed in Gmail Sent; not proof of recipient delivery.',
    ].join('\n'),
  };
}
