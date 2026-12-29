import { pool } from '@workspace/db';
import {
  databaseChanges,
  databaseSnapshot,
  type DatabaseSnapshot,
} from './database-changes';
import { discordWebhookUrl, postDiscordActivity } from './discord-provider';
import { discordReport } from './discord-report';
import { logger, logSafeError } from './logger';

const query = (text: string) => pool.query(text);

/**
 * Reports live database changes while this server runs. Counts made while no
 * server is running, or before a restart's first reading, are not reported.
 */
export function startDatabaseChangeWorker(intervalMs = 300_000) {
  const webhook = discordWebhookUrl('DISCORD_GLYPH_BACKEND_WEBHOOK');
  if (!webhook) return () => {};
  let previous: DatabaseSnapshot | undefined;
  let running = false;
  const check = async () => {
    if (running) return;
    running = true;
    try {
      const current = await databaseSnapshot(query);
      const lines = previous ? databaseChanges(previous, current) : [];
      if (lines.length) {
        for (const message of discordReport({
          monitor: 'Glyph DB Monitor',
          channel: 'backend',
          severity: 'INFO',
          title: 'Live database changes',
          lines,
          fields: [['Tables', String(lines.length)]],
        })) {
          const result = await postDiscordActivity(webhook, message);
          // A rate-limited post is retried with the next reading.
          if (result.kind === 'rate_limited') return;
        }
      }
      previous = current;
    } catch (error) {
      logSafeError(logger, error, 'Database change check failed', 'warn');
    } finally {
      running = false;
    }
  };
  void check();
  const timer = setInterval(() => void check(), intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
