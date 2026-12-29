export type DiscordActivityType = 'open' | 'click' | 'reply';

export type DiscordPostResult =
  | { kind: 'sent' }
  | { kind: 'rate_limited'; retryAfterMs: number }
  | { kind: 'blocked' }
  | { kind: 'uncertain' };

const webhookPattern = /^\/api\/webhooks\/\d+\/[A-Za-z0-9._-]+$/;

export function discordWebhookUrl(
  variable = 'DISCORD_GLYPH_CHANNEL_WEBHOOK',
): string | null {
  const configured = process.env[variable];
  if (!configured) return null;
  try {
    const url = new URL(configured);
    if (
      url.protocol !== 'https:' ||
      !['discord.com', 'discordapp.com'].includes(url.hostname) ||
      url.port !== '' ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !webhookPattern.test(url.pathname)
    )
      return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function isDiscordWebhookConfigured(): boolean {
  return discordWebhookUrl() !== null;
}

export function discordActivityText(event: {
  type: string;
  occurredAt: Date;
}): string {
  const recordedAt = event.occurredAt.toISOString();
  if (event.type === 'open')
    return `Glyph recorded a pixel-load signal at ${recordedAt}. Approximate signal only: proxies, scanners, caching, and forwarding can affect this; it does not prove a human read or recipient identity.`;
  if (event.type === 'click')
    return `Glyph recorded a tracked-link request at ${recordedAt}. Approximate signal only: scanners and forwarding can affect this; it does not prove an intentional click or recipient identity.`;
  if (event.type === 'reply')
    return `Glyph matched a reply at ${recordedAt} using standard message references. The reply may be from any participant in the conversation.`;
  throw new Error('Unsupported Discord activity type');
}

export async function postDiscordActivity(
  webhookUrl: string,
  message: string | object,
): Promise<DiscordPostResult> {
  try {
    const response = await fetch(webhookUrl, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...(typeof message === 'string' ? { content: message } : message),
        allowed_mentions: { parse: [] },
      }),
    });
    if (response.ok) return { kind: 'sent' };
    if (response.status === 429) {
      const retrySeconds = Number(response.headers.get('retry-after'));
      const boundedSeconds = Number.isFinite(retrySeconds)
        ? Math.min(3600, Math.max(1, retrySeconds))
        : 60;
      return {
        kind: 'rate_limited',
        retryAfterMs: boundedSeconds * 1000,
      };
    }
    if (response.status >= 500) return { kind: 'uncertain' };
    return { kind: 'blocked' };
  } catch {
    // A timeout, redirect or lost response can conceal an accepted webhook.
    // Never automatically resend an ambiguous Discord submission.
    return { kind: 'uncertain' };
  }
}
