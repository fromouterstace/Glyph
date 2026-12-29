import { setTimeout as delay } from 'node:timers/promises';
import { logger, logSafeError } from './logger';
import {
  claimDiscordActivity,
  finishDiscordActivity,
  holdInterruptedDiscordActivity,
  pendingDiscordActivity,
} from './discord-alert-store';
import { discordActivityCard } from './discord-activity-card';
import { discordWebhookUrl, postDiscordActivity } from './discord-provider';

let running = false;

export async function runDiscordBatch(stopping: () => boolean = () => false) {
  if (running || stopping()) return;
  const webhookUrl = discordWebhookUrl();
  if (!webhookUrl) return;
  running = true;
  try {
    await holdInterruptedDiscordActivity();
    for (const row of await pendingDiscordActivity()) {
      if (stopping()) break;
      if (!(await claimDiscordActivity(row.delivery.eventId))) continue;
      const result = await postDiscordActivity(
        webhookUrl,
        await discordActivityCard(row.event, row.message),
      );
      if (result.kind === 'rate_limited') {
        await finishDiscordActivity(row.delivery.eventId, {
          ...result,
          attempts: row.delivery.attempts + 1,
        });
      } else {
        await finishDiscordActivity(row.delivery.eventId, result);
      }
      if (result.kind === 'uncertain')
        logger.warn(
          'Discord activity outcome is uncertain; no retry scheduled',
        );
      else if (result.kind === 'blocked')
        logger.warn('Discord rejected an activity notification');
      await delay(1100);
    }
  } catch (error) {
    logSafeError(logger, error, 'Discord activity queue unavailable', 'warn');
  } finally {
    running = false;
  }
}

export function startDiscordAlertWorker() {
  if (process.env.NODE_ENV !== 'production' || !discordWebhookUrl())
    return () => {};
  let stopped = false;
  const run = () => {
    void runDiscordBatch(() => stopped);
  };
  run();
  const timer = setInterval(run, 30_000);
  timer.unref();
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}
