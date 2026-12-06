import { and, eq, gt, sql } from 'drizzle-orm';
import {
  glyphSalesforceCrmRecords as records,
  glyphSalesforceCrmSync as sync,
} from '@workspace/db';
import { withSharedReadTransaction } from './shared-read-database';
import { SalesforceError } from './salesforce-error';
import { isSalesforceQuotaCode } from './salesforce-quota';
import { normalizeLead } from './crm-lead-validation';

function disabledReason(row: typeof records.$inferSelect) {
  if (row.converted === true) return 'Lead has been converted.';
  if (row.optedOut === true) return 'Lead has opted out of email.';
  if (row.converted !== false || row.optedOut !== false)
    return 'Saved eligibility is unknown. Sync readable conversion and opt-out fields first.';
  try {
    normalizeLead({
      firstName: '',
      lastName: row.name,
      email: row.email ?? '',
      stage: null,
      notes: '',
    });
    if (/["\\]/.test(row.email ?? '')) throw new Error('Unsupported address');
    return null;
  } catch {
    return 'Lead does not have a usable saved name or email address.';
  }
}

/** Browsing saved shared business records never authorizes enrollment or a send. */
export async function listMirroredSalesforceLeadPage(
  viewerId: string,
  search: string,
  after?: string,
) {
  return withSharedReadTransaction(viewerId, async (tx) => {
    const states = await tx.select().from(sync);
    const state = states.find((item) => item.objectType === 'Lead');
    if (!state?.organizationId) throw new SalesforceError('mirror_unavailable');
    const rows = await tx
      .select()
      .from(records)
      .where(
        and(
          eq(records.objectType, 'Lead'),
          eq(records.organizationId, state.organizationId),
          eq(records.available, true),
          sql`${records.converted} IS DISTINCT FROM true`,
          after ? gt(records.salesforceId, after) : undefined,
          search.trim()
            ? sql`position(${search.trim().toLowerCase()} in lower(${records.name} || ' ' || coalesce(${records.email}, '') || ' ' || coalesce(${records.company}, ''))) > 0`
            : undefined,
        ),
      )
      .orderBy(records.salesforceId)
      .limit(26);
    const quotaUntil = Math.max(
      0,
      ...states
        .filter((item) => isSalesforceQuotaCode(item.errorCode))
        .map((item) => item.nextAt.getTime()),
    );
    return {
      organizationId: state.organizationId,
      source: 'mirror' as const,
      lastCompleteSyncAt: state.lastSuccessAt?.toISOString() ?? null,
      mirrorPartial: !state.lastSuccessAt || !!state.cursor,
      quotaRetryAt:
        quotaUntil > Date.now() ? new Date(quotaUntil).toISOString() : null,
      leads: rows.slice(0, 25).map((row) => ({
        id: row.salesforceId,
        displayName: row.name,
        // The mirror stores a full name, not separate name components.
        // Actual personalization is resolved from fresh Salesforce values.
        firstName: '',
        lastName: '',
        email: (row.email ?? '').trim().toLowerCase(),
        company: row.company ?? '',
        disabledReason: disabledReason(row),
      })),
      nextAfter: rows.length > 25 ? rows[24].salesforceId : null,
    };
  });
}
