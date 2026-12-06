import { setTimeout as delay } from 'node:timers/promises';
import { logger, logSafeError } from './logger';
import { hasSalesforceAdminAccess } from './salesforce-access';
import { salesforceActivity } from './salesforce-policy';
import {
  createSalesforceActivity,
  findSalesforceTargets,
  salesforceIdentity,
  SalesforceError,
  type SalesforceTarget,
} from './salesforce-provider';
import {
  claimSalesforceActivity,
  enqueueSalesforceActivity,
  finishSalesforceActivity,
  holdInterruptedSalesforceActivity,
  pendingSalesforceActivity,
  salesforceConsentStillValid,
} from './salesforce-store';
import { runSalesforceCalendarClickBatch } from './salesforce-calendar-click-worker';

type Pending = Awaited<ReturnType<typeof pendingSalesforceActivity>>[number];
async function processDelivery(row: Pending, stopping: () => boolean) {
  const { delivery, event, message } = row;
  if (!(await claimSalesforceActivity(delivery, message.ownerId))) return;
  try {
    if (!(await hasSalesforceAdminAccess(message.ownerId)))
      throw new SalesforceError('admin_access_required');
    let targets = delivery.targets;
    const identity = await salesforceIdentity();
    if (
      identity.organizationId !== delivery.organizationId ||
      identity.userId !== delivery.userId
    )
      throw new SalesforceError('connection_changed');
    if (!targets) {
      targets = await findSalesforceTargets(message.recipientEmail);
      if (!(await finishSalesforceActivity(event.id, { targets }))) return;
    }
    if (!targets.length) {
      await finishSalesforceActivity(event.id, {
        status: 'unmatched',
        errorCode: 'recipient_not_found',
      });
      return;
    }
    await sendTargets(row, targets, stopping);
  } catch (error) {
    await handleFailure(error, delivery, false);
  }
}
async function sendTargets(
  row: Pending,
  targets: SalesforceTarget[],
  stopping: () => boolean,
) {
  const { delivery, event, message } = row;
  let writing = false;
  try {
    for (const target of targets) {
      if (target.taskId) continue;
      if (stopping()) {
        await finishSalesforceActivity(event.id, { status: 'pending' });
        return;
      }
      if (
        !(await salesforceConsentStillValid(
          delivery,
          message.ownerId,
          event.occurredAt,
        ))
      ) {
        await finishSalesforceActivity(event.id, {
          status: 'suppressed',
          errorCode: 'consent_revoked',
        });
        return;
      }
      await assertSalesforceWriteAccess(row);
      // Provider reads can take seconds; check opt-out again after them.
      if (
        stopping() ||
        !(await salesforceConsentStillValid(
          delivery,
          message.ownerId,
          event.occurredAt,
        ))
      ) {
        await finishSalesforceActivity(event.id, {
          status: stopping() ? 'pending' : 'suppressed',
          errorCode: stopping() ? null : 'consent_revoked',
        });
        return;
      }
      writing = true;
      target.taskId = await createSalesforceActivity(
        salesforceActivity(event, message, target),
      );
      if (
        !(await finishSalesforceActivity(event.id, {
          targets,
          errorCode: null,
        }))
      )
        return;
      writing = false;
      await delay(200);
    }
    await finishSalesforceActivity(event.id, {
      status: 'sent',
      errorCode: null,
    });
  } catch (error) {
    await handleFailure(error, delivery, writing);
  }
}
async function assertSalesforceWriteAccess({ delivery, message }: Pending) {
  // Recheck shared connector identity before each destination write.
  const current = await salesforceIdentity();
  if (
    current.organizationId !== delivery.organizationId ||
    current.userId !== delivery.userId
  )
    throw new SalesforceError('connection_changed');
  if (!(await hasSalesforceAdminAccess(message.ownerId)))
    throw new SalesforceError('admin_access_required');
}

async function handleFailure(
  error: unknown,
  delivery: Pending['delivery'],
  writing: boolean,
) {
  const definite = error instanceof SalesforceError;
  const quota = definite && error.code === 'rate_limited';
  const retry = quota || (!writing && !definite && delivery.attempts + 1 < 8);
  await finishSalesforceActivity(delivery.eventId, {
    status: retry ? 'pending' : writing && !definite ? 'uncertain' : 'blocked',
    errorCode: definite
      ? error.code
      : writing
        ? 'outcome_unknown'
        : 'preflight_unavailable',
    nextAt: new Date(Date.now() + (definite ? error.retryAfter : 60) * 1000),
    ...(quota ? { attempts: delivery.attempts } : {}),
  });
  logSafeError(logger, error, 'Salesforce activity deferred or held', 'warn');
}
let running = false;
export async function runSalesforceBatch(
  stopping: () => boolean = () => false,
) {
  if (running || stopping()) return;
  running = true;
  try {
    await holdInterruptedSalesforceActivity();
    await enqueueSalesforceActivity();
    await runSalesforceCalendarClickBatch(stopping);
    for (const row of await pendingSalesforceActivity()) {
      if (stopping()) break;
      await processDelivery(row, stopping);
    }
  } catch (error) {
    logSafeError(
      logger,
      error,
      'Salesforce activity queue unavailable',
      'warn',
    );
  } finally {
    running = false;
  }
}
export function startSalesforceWorker() {
  if (process.env.NODE_ENV !== 'production') return () => {};
  let stopped = false;
  const run = () => {
    void runSalesforceBatch(() => stopped);
  };
  run();
  const timer = setInterval(run, 60_000);
  timer.unref();
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}
