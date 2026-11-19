import { ReplitConnectors } from '@replit/connectors-sdk';
import { withinDeadline } from './alert-policy';

const connectors = new ReplitConnectors();
export const slackChannelName = 'ops-sales';
type SlackResult = {
  ok?: boolean;
  error?: string;
  team_id?: string;
  team?: string;
  ts?: string;
  channel?: {
    id: string;
    name: string;
    is_member?: boolean;
    is_archived?: boolean;
  };
  channels?: Array<{
    id: string;
    name: string;
    is_member?: boolean;
    is_archived?: boolean;
  }>;
  response_metadata?: { next_cursor?: string };
};
export class SlackError extends Error {
  constructor(
    public code: string,
    public retryAfter?: number,
  ) {
    super(`Slack: ${code}`);
  }
}
export async function slackRequest(
  path: string,
  body?: object,
): Promise<SlackResult> {
  const response = await withinDeadline(
    connectors.proxy(
      'slack',
      path,
      body
        ? {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          }
        : { method: 'GET' },
    ),
    10_000,
  );
  if (response.status === 429) {
    const seconds = Number(response.headers.get('retry-after'));
    throw new SlackError(
      'ratelimited',
      Number.isFinite(seconds) ? Math.min(86400, Math.max(1, seconds)) : 60,
    );
  }
  const data = (await withinDeadline(response.json(), 5_000)) as SlackResult;
  if (!response.ok || !data.ok) {
    // A non-JSON/5xx result can conceal an accepted write. Do not call it a
    // definite rejection or automatically repeat it.
    if (response.status >= 500)
      throw new Error('Slack response outcome unknown');
    throw new SlackError(
      /^[a-z_]{1,60}$/.test(data.error ?? '')
        ? data.error!
        : 'provider_rejected',
    );
  }
  return data;
}
export type SlackDestination = {
  teamId: string;
  teamName: string;
  channelId: string;
  channelName: string;
};
export async function resolveSlackDestination(): Promise<SlackDestination> {
  const auth = await slackRequest('/auth.test', {});
  if (!auth.team_id) throw new SlackError('workspace_unknown');
  let cursor = '';
  for (let page = 0; page < 10; page++) {
    const result = await slackRequest(
      `/conversations.list?exclude_archived=true&types=public_channel&limit=200${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
    );
    const channel = result.channels?.find((c) => c.name === slackChannelName);
    if (channel) {
      if (!channel.is_member) throw new SlackError('not_in_channel');
      if (channel.is_archived) throw new SlackError('is_archived');
      return {
        teamId: auth.team_id,
        teamName: auth.team ?? 'Slack',
        channelId: channel.id,
        channelName: channel.name,
      };
    }
    cursor = result.response_metadata?.next_cursor ?? '';
    if (!cursor) break;
  }
  throw new SlackError('channel_not_found');
}
export async function verifySlackDestination(
  teamId: string,
  channelId: string,
) {
  const auth = await slackRequest('/auth.test', {});
  if (auth.team_id !== teamId) throw new SlackError('workspace_changed');
  const result = await slackRequest(
    `/conversations.info?channel=${encodeURIComponent(channelId)}`,
  );
  if (result.channel?.name !== slackChannelName || result.channel.is_archived)
    throw new SlackError('channel_changed');
  if (!result.channel.is_member) throw new SlackError('not_in_channel');
}
export async function postSlackActivity(
  channel: string,
  text: string,
  eventId: string,
) {
  const result = await slackRequest('/chat.postMessage', {
    channel,
    text,
    mrkdwn: false,
    parse: 'none',
    link_names: false,
    unfurl_links: false,
    unfurl_media: false,
    metadata: {
      event_type: 'glyph_activity',
      event_payload: { event_id: eventId },
    },
  });
  if (!result.ts) throw new Error('Slack message confirmation missing');
  return result.ts;
}
