import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  discordWebhookUrl,
  postDiscordActivity,
} from '../../artifacts/api-server/src/lib/discord-provider.ts';
import { discordReport } from '../../artifacts/api-server/src/lib/discord-report.ts';
import { loadState, saveState } from './file-changes.mjs';

export const root = fileURLToPath(new URL('../../', import.meta.url));

/**
 * Polls a source, posts differences and remembers the last reported state, so
 * changes made while the monitor was stopped are reported when it restarts.
 */
export async function monitor(source) {
  const { name, variable, title, label, channel, read, diff } = source;
  const webhook = discordWebhookUrl(variable);
  if (!webhook) {
    console.error(`${name}: ${variable} is missing or not a Discord webhook.`);
    return;
  }
  const file = path.join(root, '.local/state', `${name}.json`);
  const post = async (heading, lines) => {
    const messages = discordReport({
      monitor: label,
      channel,
      severity: 'INFO',
      title: heading,
      lines,
      fields: [
        ['Changes', String(lines.length)],
        ['IPv4', 'not collected'],
        ['IPv6', 'not collected'],
      ],
    });
    for (const message of messages) {
      const { kind } = await postDiscordActivity(webhook, message);
      console.log(`${name}: post ${kind}`);
      if (kind === 'rate_limited') return kind;
    }
    return 'sent';
  };
  let previous = await loadState(file);
  if (!previous) {
    previous = await read();
    await saveState(file, previous);
    await post(`${title}: monitoring started`, ['Watching for changes.']);
  }
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, 30_000));
    try {
      const current = await read();
      const lines = diff(previous, current);
      if (!lines.length) continue;
      const kind = await post(
        `${lines.length} ${title.toLowerCase()} detected`,
        lines,
      );
      if (kind === 'rate_limited') continue;
      previous = current;
      await saveState(file, previous);
    } catch {
      console.error(`${name}: check failed; retrying.`);
    }
  }
}
