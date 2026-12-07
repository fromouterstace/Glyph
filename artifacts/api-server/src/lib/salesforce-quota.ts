import { sql } from 'drizzle-orm';
import { glyphSalesforceCrmSync as sync } from '@workspace/db';
import { withCrmSyncTransaction } from './salesforce-crm-transaction';
import { SalesforceError } from './salesforce-error';

// Reuse the shared connector checkpoints: no owner data, credentials or new DDL.
const quotaRows = sql`split_part(${sync.errorCode}, ':', 1) = 'rate_limited'`;
const MAX_SECONDS = 86_400;
const PROBE_MS = 30_000;
export function isSalesforceQuotaCode(code: string | null) {
  return (
    code === 'rate_limited' || /^rate_limited:\d+(?::probe)?$/.test(code ?? '')
  );
}
function remaining(until: number, now: number) {
  return Math.max(1, Math.ceil((until - now) / 1000));
}
export function salesforceRetrySeconds(header: string | null, now: number) {
  if (!header?.trim()) return 0;
  const value = header.trim();
  const seconds = /^\d+(?:\.\d+)?$/.test(value)
    ? Math.ceil(Number(value))
    : Math.ceil((Date.parse(value) - now) / 1000);
  return Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
}

/** All callers consult durable state; only one data request probes after expiry. */
export async function beginSalesforceRequest(quotaBearing: boolean) {
  return withCrmSyncTransaction(async (tx) => {
    const now = Date.now();
    const rows = await tx.select().from(sync).where(quotaRows);
    const until = Math.max(0, ...rows.map((row) => row.nextAt.getTime()));
    if (until > now)
      throw new SalesforceError('rate_limited', remaining(until, now));
    if (!rows.length || !quotaBearing) return null;
    const probeUntil = now + PROBE_MS;
    await tx
      .update(sync)
      .set({
        nextAt: new Date(probeUntil),
        errorCode: sql`split_part(${sync.errorCode}, ':', 1) || ':' || coalesce(nullif(split_part(${sync.errorCode}, ':', 2), ''), '60') || ':probe'`,
      })
      .where(quotaRows);
    return probeUntil;
  });
}

/** A success or unrelated failure cannot erase a newer replica's quota hold. */
export async function finishSalesforceProbe(
  probeUntil: number | null,
  succeeded: boolean,
) {
  if (probeUntil === null) return;
  await withCrmSyncTransaction(async (tx) => {
    await tx
      .update(sync)
      .set(
        succeeded
          ? { errorCode: null, nextAt: new Date(Date.now()) }
          : { nextAt: new Date(Date.now() + 60_000) },
      )
      .where(sql`${quotaRows} AND ${sync.nextAt} = ${new Date(probeUntil)}`);
  });
}

/** Concurrent failures extend a hold, but never repeatedly double one outage. */
export async function holdSalesforceQuota(
  dailyQuota: boolean,
  retryHeader: string | null,
) {
  return withCrmSyncTransaction(async (tx) => {
    const now = Date.now();
    await tx
      .insert(sync)
      .values([{ objectType: 'Lead' }, { objectType: 'Opportunity' }])
      .onConflictDoNothing();
    const rows = await tx.select().from(sync).where(quotaRows);
    const previous = Math.max(
      0,
      ...rows.map((row) => Number(row.errorCode?.split(':')[1]) || 0),
    );
    // Probe reservations carry the previous delay. Ordinary overlapping holds
    // keep their existing deadline rather than doubling for each queued job.
    const until = Math.max(0, ...rows.map((row) => row.nextAt.getTime()));
    const probing = rows.some((row) => row.errorCode?.endsWith(':probe'));
    const base = dailyQuota ? 900 : 60;
    const backoff = Math.min(
      MAX_SECONDS,
      Math.max(base, previous * (until <= now || probing ? 2 : 1)),
    );
    const seconds = Math.max(backoff, salesforceRetrySeconds(retryHeader, now));
    const deadline = Math.max(until, now + seconds * 1000);
    await tx.update(sync).set({
      errorCode: `rate_limited:${seconds}`,
      nextAt: new Date(deadline),
    });
    return remaining(deadline, now);
  });
}
