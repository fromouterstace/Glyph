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
type SlackRow = Awaited<ReturnType<typeof pendingSlackActivity>>[number];

async function authorizeSlackOwner(
  row: SlackRow,
  admins: Map<string, boolean>,
) {
  const { message, event } = row;
  try {
    if (!admins.has(message.ownerId))
      admins.set(message.ownerId, await hasSlackAdminAccess(message.ownerId));
    if (!admins.get(message.ownerId)) {
      await blockUnauthorizedSlackActivity(event.id);
      return false;
    }
    return true;
  } catch (error) {
    logSafeError(
      logger,
      error,
      'Slack account authorization unavailable',
      'warn',
    );
    await deferSlackPreflight(event.id);
    return false;
  }
}

async function preflightSlackDestination(
  row: SlackRow,
  verified: Set<string>,
  unavailable: Set<string>,
) {
  const { delivery, event } = row;
  const target = `${delivery.teamId}:${delivery.channelId}`;
  if (unavailable.has(target)) {
    await deferSlackPreflight(event.id);
    return false;
  }
  try {
    if (!verified.has(target)) {
      await verifySlackDestination(delivery.teamId, delivery.channelId);
      verified.add(target);
    }
    return true;
  } catch (error) {
    // This read-only preflight never submitted a message.
    logSafeError(logger, error, 'Slack destination unavailable', 'warn');
    unavailable.add(target);
    await deferSlackPreflight(event.id);
    return false;
  }
}

async function submitSlackActivity({ delivery, message, event }: SlackRow) {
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
}

function slackDeliveryIsExpired({ delivery, config, event }: SlackRow) {
  return (
    !currentSlackConsent(delivery, config, event.occurredAt) ||
    delivery.attempts >= 8
  );
}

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
      const { delivery, message } = row;
      if (slackDeliveryIsExpired(row)) {
        await claimSlackActivity(delivery, message.ownerId);
        continue;
      }
      if (!(await authorizeSlackOwner(row, admins))) continue;
      if (!(await preflightSlackDestination(row, verified, unavailable)))
        continue;
      if (stopping() || !(await claimSlackActivity(delivery, message.ownerId)))
        continue;
      await submitSlackActivity(row);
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
