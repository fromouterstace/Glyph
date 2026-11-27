import { salesforceIdentity, SalesforceError } from './salesforce-provider';
import {
  crmSourceFields,
  crmSourcePage,
  crmSyncError,
  type CrmObject,
} from './salesforce-crm-provider';
import {
  claimCrmSync,
  beginCrmScan,
  commitCrmPage,
  failCrmSync,
  renewCrmLease,
} from './salesforce-crm-store';
import { logger } from './logger';
import { contactEmailedLeads } from './salesforce-lead-status';

/** At most one bounded source page per object/tick; leases survive process loss. */
export async function runSalesforceCrmBatch(stopped = () => false) {
  for (const objectType of ['Lead', 'Opportunity'] as CrmObject[]) {
    if (stopped()) break;
    let state = await claimCrmSync(objectType);
    if (!state) continue;
    try {
      const before = await salesforceIdentity();
      if (
        !state.cursor ||
        state.organizationId !== before.organizationId ||
        state.userId !== before.userId
      ) {
        const started = await beginCrmScan(
          state,
          before,
          await crmSourceFields(objectType),
        );
        if (!started) continue;
        state = started;
      }
      const page = await crmSourcePage(objectType, state.fields, state.cursor);
      if (state.expected !== null && state.expected !== page.expected)
        throw new SalesforceError('incomplete_crm_scan');
      if (page.nextCursor && state.seenCursors.includes(page.nextCursor))
        throw new SalesforceError('invalid_crm_cursor');
      if (page.done && state.processed + page.records.length < page.expected)
        throw new SalesforceError('incomplete_crm_scan');
      const automationWarning = await reconcileLeadStatus(
        state,
        page,
        before,
        stopped,
      );
      const after = await salesforceIdentity();
      if (
        before.organizationId !== after.organizationId ||
        before.userId !== after.userId
      )
        throw new SalesforceError('connection_changed');
      if (stopped()) {
        await failCrmSync(state, 'interrupted', 60_000);
        break;
      }
      await commitCrmPage(state, page, automationWarning);
    } catch (error) {
      const failure = crmSyncError(error);
      await failCrmSync(state, failure.code, failure.retryMs);
      logger.warn(
        { objectType, code: failure.code },
        'Salesforce CRM sync held for retry',
      );
      if (failure.code === 'rate_limited') break;
    }
  }
}
export function startSalesforceCrmWorker() {
  let stopped = false;
  let running = false;
  const run = () => {
    if (stopped || running) return;
    running = true;
    void runSalesforceCrmBatch(() => stopped)
      .catch(() => {
        logger.error(
          { code: 'crm_sync_worker_unavailable' },
          'Salesforce CRM sync could not run',
        );
      })
      .finally(() => {
        running = false;
      });
  };
  run();
  const timer = setInterval(run, 15_000);
  timer.unref();
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}
async function reconcileLeadStatus(
  state: NonNullable<Awaited<ReturnType<typeof claimCrmSync>>>,
  page: Awaited<ReturnType<typeof crmSourcePage>>,
  identity: Awaited<ReturnType<typeof salesforceIdentity>>,
  stopped: () => boolean,
) {
  if (state.objectType !== 'Lead') return null;
  return contactEmailedLeads(page.records, identity, async () => {
    if (stopped() || !(await renewCrmLease(state)))
      throw new SalesforceError('interrupted');
  });
}
