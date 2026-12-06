import { setTimeout as delay } from 'node:timers/promises';
import { logger, logSafeError } from './logger';
import { hasSalesforceAdminAccess } from './salesforce-access';
import {
  findSalesforceCalendarClickLead,
  readSalesforceCalendarClickFlag,
  SalesforceError,
  salesforceIdentity,
  setSalesforceCalendarClickFlag,
} from './salesforce-provider';
import {
  claimSalesforceCalendarClick,
  deferSalesforceCalendarClick,
  finishSalesforceCalendarClick,
  holdInterruptedSalesforceCalendarClicks,
  pendingSalesforceCalendarClicks,
  storeSalesforceCalendarClickLead,
  type PendingSalesforceCalendarClick,
} from './salesforce-calendar-click-store';
import { singleRecipientEmail } from './salesforce-calendar-click-policy';

async function processCalendarClick(
  row: PendingSalesforceCalendarClick,
  stopping: () => boolean,
) {
  const { delivery, message } = row;
  if (!(await claimSalesforceCalendarClick(delivery))) return;
  let writing = false;
  try {
    if (!(await hasSalesforceAdminAccess(message.ownerId)))
      throw new SalesforceError('admin_access_required');
    const identity = await salesforceIdentity();
    if (
      identity.organizationId !== delivery.organizationId ||
      identity.userId !== delivery.userId
    )
      throw new SalesforceError('connection_changed');
    const email = singleRecipientEmail(message);
    if (!email) {
      await finishSalesforceCalendarClick(delivery.messageId, {
        status: 'unmatched',
        errorCode: 'ambiguous_recipient',
      });
      return;
    }
    if (stopping()) {
      await finishSalesforceCalendarClick(delivery.messageId, {
        status: 'pending',
        nextAt: new Date(Date.now() + 30_000),
      });
      return;
    }
    if (delivery.status === 'uncertain' && delivery.leadId) {
      if (await readSalesforceCalendarClickFlag(delivery.leadId)) {
        await finishSalesforceCalendarClick(delivery.messageId, {
          status: 'sent',
          errorCode: null,
        });
        return;
      }
    }
    const match = await findSalesforceCalendarClickLead(email);
    if (match.kind === 'unmatched') {
      await finishSalesforceCalendarClick(delivery.messageId, {
        status: 'unmatched',
        errorCode: 'lead_not_found',
      });
      return;
    }
    if (match.kind === 'ambiguous') {
      await finishSalesforceCalendarClick(delivery.messageId, {
        status: 'blocked',
        errorCode: 'ambiguous_lead',
      });
      return;
    }
    if (!(await storeSalesforceCalendarClickLead(delivery.messageId, match.id)))
      return;
    if (match.checked) {
      await finishSalesforceCalendarClick(delivery.messageId, {
        status: 'sent',
        leadId: match.id,
        errorCode: null,
      });
      return;
    }
    if (stopping()) {
      await finishSalesforceCalendarClick(delivery.messageId, {
        status: 'pending',
        leadId: match.id,
        nextAt: new Date(Date.now() + 30_000),
      });
      return;
    }
    writing = true;
    await setSalesforceCalendarClickFlag(match.id);
    await finishSalesforceCalendarClick(delivery.messageId, {
      status: 'sent',
      leadId: match.id,
      errorCode: null,
    });
    writing = false;
    await delay(150);
  } catch (error) {
    const definite = error instanceof SalesforceError;
    if (definite && error.code === 'rate_limited') {
      await deferSalesforceCalendarClick(
        delivery,
        'pending',
        'rate_limited',
        error.retryAfter,
      );
      return;
    }
    if (
      definite &&
      [
        'admin_access_required',
        'connection_changed',
        'calendar_click_field_unavailable',
        'access_denied',
        'invalid_lead_record',
        'request_rejected',
      ].includes(error.code)
    ) {
      await deferSalesforceCalendarClick(delivery, 'blocked', error.code);
      return;
    }
    if (delivery.attempts >= 8) {
      await deferSalesforceCalendarClick(
        delivery,
        'blocked',
        writing ? 'outcome_unknown' : 'preflight_unavailable',
      );
      return;
    }
    await deferSalesforceCalendarClick(
      delivery,
      writing ? 'uncertain' : 'pending',
      writing ? 'outcome_unknown' : 'preflight_unavailable',
      writing ? 30 : Math.min(300, 15 * delivery.attempts),
    );
    logSafeError(
      logger,
      error,
      'Calendar-click Salesforce update deferred or held',
      'warn',
    );
  }
}

export async function runSalesforceCalendarClickBatch(
  stopping: () => boolean = () => false,
) {
  try {
    await holdInterruptedSalesforceCalendarClicks();
    for (const row of await pendingSalesforceCalendarClicks()) {
      if (stopping()) break;
      await processCalendarClick(row, stopping);
    }
  } catch (error) {
    logSafeError(
      logger,
      error,
      'Calendar-click Salesforce queue unavailable',
      'warn',
    );
  }
}
