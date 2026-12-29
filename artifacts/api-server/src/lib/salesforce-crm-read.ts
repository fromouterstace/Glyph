import { and, eq, sql } from 'drizzle-orm';
import {
  glyphSalesforceCrmRecords as records,
  glyphSalesforceCrmSync as sync,
} from '@workspace/db';
import { withSharedReadTransaction } from './shared-read-database';
import { isSalesforceQuotaCode } from './salesforce-quota';
import { isCrmSyncPaused } from './salesforce-crm-store';

const errors: Record<string, string> = {
  lead_status_permission_required:
    'Records were imported, but Contacted automation needs a writable Lead Status field and an active Contacted status in Salesforce.',
  lead_status_update_failed:
    'Records were imported, but an automatic Contacted update or email-activity check failed. Check Salesforce activity access, validation rules and Lead permissions; automatic sync will retry.',
  access_denied:
    'Salesforce access was denied. An administrator should check the connection and read permissions.',
  rate_limited:
    'Salesforce is limiting requests. Automatic sync will retry after its cooldown.',
  object_not_readable:
    'The connected Salesforce account cannot read this object or its required ID and Name fields.',
  connection_changed:
    'The Salesforce connection changed during a read. No page was imported; automatic sync will retry.',
  request_rejected:
    'Salesforce rejected the read. An expired page cursor will restart safely on the next attempt.',
  incomplete_crm_scan:
    'Salesforce returned an incomplete scan. Retained records have not been removed; sync will retry.',
  invalid_crm_cursor:
    'Salesforce returned an invalid or repeated page cursor. Sync stopped without declaring completion.',
};
export async function listSalesforceCrmRecords(
  viewerId: string,
  filters: {
    section: 'leads' | 'opportunities';
    search?: string;
    stage?: string;
    offset?: number;
  },
) {
  return withSharedReadTransaction(viewerId, async (tx) => {
    const objectType = filters.section === 'leads' ? 'Lead' : 'Opportunity';
    const [state] = await tx
      .select()
      .from(sync)
      .where(eq(sync.objectType, objectType));
    const source = and(
      eq(records.objectType, objectType),
      eq(records.available, true),
      eq(records.organizationId, state?.organizationId ?? ''),
    );
    // position(), rather than LIKE, gives literal full-directory substring search.
    const filter = and(
      source,
      filters.stage ? eq(records.stage, filters.stage) : undefined,
      filters.search?.trim()
        ? sql`position(${filters.search.trim().toLowerCase()} in lower(
        ${records.name} || ' ' || coalesce(${records.email},'') || ' ' ||
        coalesce(${records.company},'') || ' ' || ${records.salesforceId})) > 0`
        : undefined,
    );
    const [{ total }] = await tx
      .select({ total: sql<number>`count(*)::int` })
      .from(records)
      .where(filter);
    const items = await tx
      .select({
        id: records.salesforceId,
        objectType: records.objectType,
        name: records.name,
        email: records.email,
        company: records.company,
        stage: records.stage,
        amount: records.amount,
        currency: records.currency,
        closeDate: records.closeDate,
        converted: records.converted,
        optedOut: records.optedOut,
        modifiedAt: records.modifiedAt,
        syncedAt: records.syncedAt,
      })
      .from(records)
      .where(filter)
      .orderBy(sql`lower(${records.name})`, records.salesforceId)
      .limit(50)
      .offset(filters.offset ?? 0);
    const stages = await tx
      .selectDistinct({ stage: records.stage })
      .from(records)
      .where(source)
      .orderBy(records.stage);
    return {
      items: items.map((item) => ({
        ...item,
        syncedAt: item.syncedAt.toISOString(),
      })),
      total,
      offset: filters.offset ?? 0,
      limit: 50,
      stages: stages.flatMap(({ stage }) => (stage ? [stage] : [])),
      sync: isCrmSyncPaused()
        ? pausedSync(presentSync(state))
        : presentSync(state),
    };
  });
}

function presentSync(state: typeof sync.$inferSelect | undefined) {
  if (!state)
    return {
      phase: 'queued',
      processed: 0,
      expected: null,
      lastSuccessAt: null,
      nextSyncAt: null,
      error: null,
      omittedFields: [],
    };
  return {
    phase: syncPhase(state),
    processed: state.processed,
    expected: state.expected,
    lastSuccessAt: state.lastSuccessAt?.toISOString() ?? null,
    nextSyncAt: state.nextAt.toISOString(),
    error: state.errorCode
      ? (errors[
          isSalesforceQuotaCode(state.errorCode)
            ? 'rate_limited'
            : state.errorCode
        ] ??
        'Salesforce sync is temporarily unavailable. Retained data is preserved; automatic retry is scheduled.')
      : null,
    omittedFields: state.omittedFields,
  };
}
function pausedSync(state: ReturnType<typeof presentSync>) {
  return { ...state, phase: 'paused', nextSyncAt: null, error: null };
}
function syncPhase(state: typeof sync.$inferSelect) {
  if (state.errorCode) return 'error';
  if (
    (state.leaseUntil && state.leaseUntil.getTime() > Date.now()) ||
    state.cursor
  )
    return 'syncing';
  return state.lastSuccessAt ? 'ready' : 'queued';
}
