import { SlackError } from './slack-provider';

export const slackActivityTypes = ['sent', 'open', 'click', 'reply'] as const;
export function slackActivityText(
  event: { type: string; occurredAt: Date },
  message: { subject: string; recipientEmail: string },
) {
  const names: Record<string, string> = {
    sent: 'Sent email confirmed',
    open: 'Pixel-load signal',
    click: 'Tracked-link request',
    reply: 'Reply detected',
  };
  const clean = (s: string, limit: number) =>
    Array.from(s.slice(0, limit))
      .map((c) => (c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127 ? ' ' : c))
      .join('')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;');
  const approximate = event.type === 'open' || event.type === 'click';
  return [
    `Glyph — ${names[event.type] ?? 'Activity'}`,
    `Subject: ${clean(message.subject, 300)}`,
    `Addressed to: ${clean(message.recipientEmail, 254)}`,
    `Recorded time: ${event.occurredAt.toISOString()}`,
    approximate
      ? 'Approximate signal only—not proof of a human read, click or recipient identity. Proxies, scanners and forwarding can affect signals.'
      : event.type === 'reply'
        ? 'Matched through standard message references; may be from any participant in the thread.'
        : 'Confirmed in Gmail Sent; not proof of recipient delivery.',
  ].join('\n');
}
export function slackFailure(error: unknown, attempts: number) {
  if (error instanceof SlackError) {
    return {
      status:
        error.code === 'ratelimited' && attempts < 8
          ? ('pending' as const)
          : ('blocked' as const),
      errorCode: error.code,
      nextAt: new Date(Date.now() + (error.retryAfter ?? 60) * 1000),
    };
  }
  return {
    status: 'uncertain' as const,
    errorCode: 'outcome_unknown',
    nextAt: new Date(),
  };
}
