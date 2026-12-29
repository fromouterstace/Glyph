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
  isCrmSyncPaused,
} from './salesforce-crm-store';
import { logger } from './logger';
import { contactEmailedLeads } from './salesforce-lead-status';

/** At most one bounded source page per object/tick; leases survive process loss. */
export async function runSalesforceCrmBatch(stopped = () => false) {
  for (const objectType of ['Lead', 'Opportunity'] as CrmObject[]) {
    if (stopped()) break;
    if (await syncCrmObject(objectType, stopped)) break;
  }
}

type CrmSyncState = NonNullable<Awaited<ReturnType<typeof claimCrmSync>>>;

async function syncCrmObject(
  objectType: CrmObject,
  stopped: () => boolean,
): Promise<boolean> {
  const state = await claimCrmSync(objectType);
  if (!state) return false;
  return syncClaimedCrmObject(objectType, state, stopped);
}

async function syncClaimedCrmObject(
  objectType: CrmObject,
  claimed: CrmSyncState,
  stopped: () => boolean,
): Promise<boolean> {
  let state = claimed;
  try {
    const before = await salesforceIdentity();
    const started = await startCrmScanIfNeeded(objectType, state, before);
    if (!started) return false;
    state = started;
    const page = await crmSourcePage(objectType, state.fields, state.cursor);
    assertCompleteCrmPage(state, page);
    const automationWarning = await reconcileLeadStatus(
      state,
      page,
      before,
      stopped,
    );
    await assertSalesforceIdentity(before);
    if (stopped()) {
      await failCrmSync(state, 'interrupted', 60_000);
      return false;
    }
    await commitCrmPage(state, page, automationWarning);
  } catch (error) {
    const failure = crmSyncError(error);
    await failCrmSync(state, failure.code, failure.retryMs);
    logger.warn(
      { objectType, code: failure.code },
      'Salesforce CRM sync held for retry',
    );
    return failure.code === 'rate_limited';
  }
  return false;
}

async function startCrmScanIfNeeded(
  objectType: CrmObject,
  state: CrmSyncState,
  identity: Awaited<ReturnType<typeof salesforceIdentity>>,
) {
  if (
    state.cursor &&
    state.organizationId === identity.organizationId &&
    state.userId === identity.userId
  )
    return state;
  return beginCrmScan(state, identity, await crmSourceFields(objectType));
}

function assertCompleteCrmPage(
  state: CrmSyncState,
  page: Awaited<ReturnType<typeof crmSourcePage>>,
) {
  if (state.expected !== null && state.expected !== page.expected)
    throw new SalesforceError('incomplete_crm_scan');
  if (page.nextCursor && state.seenCursors.includes(page.nextCursor))
    throw new SalesforceError('invalid_crm_cursor');
  if (page.done && state.processed + page.records.length < page.expected)
    throw new SalesforceError('incomplete_crm_scan');
}

async function assertSalesforceIdentity(
  expected: Awaited<ReturnType<typeof salesforceIdentity>>,
) {
  const actual = await salesforceIdentity();
  if (
    expected.organizationId !== actual.organizationId ||
    expected.userId !== actual.userId
  )
    throw new SalesforceError('connection_changed');
}
export function startSalesforceCrmWorker() {
  if (process.env.NODE_ENV !== 'production' || isCrmSyncPaused())
    return () => {};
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
  const timer = setInterval(run, 60_000);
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
