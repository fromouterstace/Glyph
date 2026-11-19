import { setTimeout as delay } from 'node:timers/promises';
import { logger, logSafeError } from './logger';
import { slackActivityText, slackFailure } from './slack-policy';
import { postSlackActivity, verifySlackDestination } from './slack-provider';
import {
  blockUnauthorizedSlackActivity,
  claimSlackActivity,
  currentSlackConsent,
  deferSlackPreflight,
  enqueueSlackActivity,
  finishSlackActivity,
  holdInterruptedSlackActivity,
  pendingSlackActivity,
} from './slack-alert-store';
import { hasSlackAdminAccess } from './slack-access';

let running = false;
export async function runSlackBatch(stopping: () => boolean = () => false) {
  if (running || stopping()) return;
  running = true;
  try {
    await holdInterruptedSlackActivity();
    await enqueueSlackActivity();
    const verified = new Set<string>();
    const unavailable = new Set<string>();
    const admins = new Map<string, boolean>();
    for (const row of await pendingSlackActivity()) {
      if (stopping()) break;
      const { delivery, message, event } = row;
      if (
        !currentSlackConsent(delivery, row.config, event.occurredAt) ||
        delivery.attempts >= 8
      ) {
        await claimSlackActivity(delivery, message.ownerId);
        continue;
      }
      const target = `${delivery.teamId}:${delivery.channelId}`;
      try {
        if (!admins.has(message.ownerId))
          admins.set(
            message.ownerId,
            await hasSlackAdminAccess(message.ownerId),
          );
        if (!admins.get(message.ownerId)) {
          await blockUnauthorizedSlackActivity(event.id);
          continue;
        }
      } catch (error) {
        logSafeError(
          logger,
          error,
          'Slack account authorization unavailable',
          'warn',
        );
        await deferSlackPreflight(event.id);
        continue;
      }
      if (unavailable.has(target)) {
        await deferSlackPreflight(event.id);
        continue;
      }
      try {
        if (!verified.has(target)) {
          await verifySlackDestination(delivery.teamId, delivery.channelId);
          verified.add(target);
        }
      } catch (error) {
        // Read-only preflight did not submit a message. Keep the durable event
        // pending; expiry and revoked consent are checked by the atomic claim.
        logSafeError(logger, error, 'Slack destination unavailable', 'warn');
        unavailable.add(target);
        await deferSlackPreflight(event.id);
        continue;
      }
      if (stopping() || !(await claimSlackActivity(delivery, message.ownerId)))
        continue;
      try {
        const slackTs = await postSlackActivity(
          delivery.channelId,
          slackActivityText(event, message),
          event.id,
        );
        await finishSlackActivity(event.id, {
          status: 'sent',
          slackTs,
          errorCode: null,
        });
      } catch (error) {
        await finishSlackActivity(
          event.id,
          slackFailure(error, delivery.attempts + 1),
        );
        logSafeError(
          logger,
          error,
          'Slack delivery held or explicitly rate-limited',
          'warn',
        );
      }
      await delay(1100);
    }
  } catch (error) {
    logSafeError(logger, error, 'Slack activity queue unavailable', 'warn');
  } finally {
    running = false;
  }
}
export function startSlackAlertWorker() {
  // Preview/tests must never forward real account activity to the workspace.
  if (process.env.NODE_ENV !== 'production') return () => {};
  let stopped = false;
  const run = () => {
    void runSlackBatch(() => stopped);
  };
  run();
  const timer = setInterval(run, 30_000);
  timer.unref();
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}
