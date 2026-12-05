import { randomUUID } from 'node:crypto';
import { and, eq, lte, or, isNull, sql } from 'drizzle-orm';
import {
  db,
  glyphSalesforceCrmRecords as records,
  glyphSalesforceCrmSync as sync,
} from '@workspace/db';
import type { OwnerTransaction } from './owner-database';
import type { CrmObject, crmSourcePage } from './salesforce-crm-provider';
import { SalesforceError } from './salesforce-error';
import type { SalesforceIdentity } from './salesforce-provider';

/** Narrow internal job scope. Never accepts an HTTP-supplied capability. */
export function withCrmSyncTransaction<T>(
  work: (tx: OwnerTransaction) => Promise<T>,
) {
  return db.transaction(async (tx) => {
    // Serialize only short database commits, never provider reads. This also
    // gives multi-object resets, quota holds and manual requests one lock order.
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext('glyph-salesforce-crm-identity'))`,
    );
    await tx.execute(
      sql`SELECT set_config('glyph.salesforce_crm_sync','true',true)`,
    );
    return work(tx);
  });
}
export type CrmCheckpoint = typeof sync.$inferSelect;
function held(state: CrmCheckpoint) {
  return and(
    eq(sync.objectType, state.objectType),
    eq(sync.leaseToken, state.leaseToken!),
    state.organizationId
      ? eq(sync.organizationId, state.organizationId)
      : isNull(sync.organizationId),
    sql`${sync.leaseUntil} > now()`,
  );
}
export async function claimCrmSync(objectType: CrmObject) {
  return withCrmSyncTransaction(async (tx) => {
    await tx
      .insert(sync)
      .values([{ objectType: 'Lead' }, { objectType: 'Opportunity' }])
      .onConflictDoNothing();
    const [state] = await tx
      .update(sync)
      .set({
        leaseToken: randomUUID(),
        leaseUntil: new Date(Date.now() + 120_000),
      })
      .where(
        and(
          eq(sync.objectType, objectType),
          lte(sync.nextAt, new Date()),
          or(isNull(sync.leaseUntil), lte(sync.leaseUntil, new Date())),
        ),
      )
      .returning();
    return state ?? null;
  });
}
export async function beginCrmScan(
  state: CrmCheckpoint,
  identity: SalesforceIdentity,
  selection: { fields: string[]; omitted: string[] },
) {
  return withCrmSyncTransaction(async (tx) => {
    const [current] = await tx
      .select()
      .from(sync)
      .where(held(state))
      .for('update');
    if (!current) return null;
    if (
      state.organizationId !== identity.organizationId ||
      state.userId !== identity.userId
    ) {
      // Switching connector principals must not expose the previous principal's
      // cached rows while the new, possibly narrower scan is still incomplete.
      await tx.update(records).set({ available: false });
      await tx
        .update(sync)
        .set({
          organizationId: identity.organizationId,
          userId: identity.userId,
          runId: null,
          cursor: null,
          fields: [],
          omittedFields: [],
          seenCursors: [],
          processed: 0,
          expected: null,
          lastSuccessAt: null,
          errorCode: sql`CASE WHEN split_part(${sync.errorCode}, ':', 1) = 'rate_limited' THEN ${sync.errorCode} ELSE NULL END`,
          leaseToken: null,
          leaseUntil: null,
          nextAt: sql`CASE WHEN split_part(${sync.errorCode}, ':', 1) = 'rate_limited' THEN ${sync.nextAt} ELSE ${new Date()} END`,
        })
        .where(sql`${sync.objectType} <> ${state.objectType}`);
    }
    const [started] = await tx
      .update(sync)
      .set({
        organizationId: identity.organizationId,
        userId: identity.userId,
        runId: randomUUID(),
        cursor: null,
        fields: selection.fields,
        omittedFields: selection.omitted,
        seenCursors: [],
        processed: 0,
        expected: null,
        lastSuccessAt:
          state.organizationId === identity.organizationId &&
          state.userId === identity.userId
            ? state.lastSuccessAt
            : null,
        errorCode: sql`CASE WHEN split_part(${sync.errorCode}, ':', 1) = 'rate_limited' THEN ${sync.errorCode} ELSE NULL END`,
      })
      .where(held(state))
      .returning();
    return started ?? null;
  });
}
export async function commitCrmPage(
  state: CrmCheckpoint,
  page: Awaited<ReturnType<typeof crmSourcePage>>,
  automationWarning: string | null = null,
) {
  const warning =
    automationWarning ??
    (state.errorCode?.startsWith('lead_status_') ? state.errorCode : null);
  return withCrmSyncTransaction(async (tx) => {
    // Lock/check the fence before either records or the cursor can change.
    const [lease] = await tx
      .select()
      .from(sync)
      .where(held(state))
      .for('update');
    if (!lease || lease.runId !== state.runId) return false;
    const now = new Date();
    if (page.records.length) {
      await tx
        .insert(records)
        .values(
          page.records.map((record) => ({
            ...record,
            organizationId: state.organizationId!,
            objectType: state.objectType,
            runId: state.runId!,
            available: true,
            syncedAt: now,
          })),
        )
        .onConflictDoUpdate({
          target: [
            records.organizationId,
            records.objectType,
            records.salesforceId,
          ],
          set: {
            name: sql`excluded.name`,
            email: sql`excluded.email`,
            company: sql`excluded.company`,
            title: sql`excluded.title`,
            phone: sql`excluded.phone`,
            companyName: sql`excluded.company_name`,
            website: sql`excluded.website`,
            socialLinks: sql`excluded.social_links`,
            companyKey: sql`excluded.company_key`,
            companyDomain: sql`excluded.company_domain`,
            stage: sql`excluded.stage`,
            amount: sql`excluded.amount`,
            currency: sql`excluded.currency`,
            closeDate: sql`excluded.close_date`,
            converted: sql`excluded.converted`,
            optedOut: sql`excluded.opted_out`,
            modifiedAt: sql`excluded.modified_at`,
            runId: state.runId!,
            available: true,
            syncedAt: now,
          },
        });
    }
    if (page.done) {
      const [{ total }] = await tx
        .select({ total: sql<number>`count(*)::int` })
        .from(records)
        .where(
          and(
            eq(records.organizationId, state.organizationId!),
            eq(records.objectType, state.objectType),
            eq(records.runId, state.runId!),
          ),
        );
      if (total !== page.expected)
        throw new SalesforceError('incomplete_crm_scan');
      // Retain source history; only a complete traversal may mark absent rows unavailable.
      await tx
        .update(records)
        .set({ available: false })
        .where(
          and(
            eq(records.organizationId, state.organizationId!),
            eq(records.objectType, state.objectType),
            sql`${records.runId} <> ${state.runId}`,
          ),
        );
    }
    await tx
      .update(sync)
      .set({
        cursor: page.nextCursor,
        processed: state.processed + page.records.length,
        expected: page.expected,
        errorCode: sql`CASE WHEN split_part(${sync.errorCode}, ':', 1) = 'rate_limited' THEN ${sync.errorCode} ELSE ${
          warning
        } END`,
        leaseToken: null,
        leaseUntil: null,
        seenCursors: page.nextCursor
          ? [...state.seenCursors, page.nextCursor]
          : [],
        nextAt: sql`CASE WHEN split_part(${sync.errorCode}, ':', 1) = 'rate_limited' THEN greatest(${sync.nextAt}, ${new Date(now.getTime() + (page.done ? 300_000 : 0))}) ELSE ${new Date(now.getTime() + (page.done ? 300_000 : 0))} END`,
        ...(page.done ? { lastSuccessAt: now } : {}),
      })
      .where(held(state));
    return true;
  });
}
export async function failCrmSync(
  state: CrmCheckpoint,
  code: string,
  retryMs: number,
) {
  await withCrmSyncTransaction(async (tx) => {
    const [current] = await tx
      .select({ objectType: sync.objectType })
      .from(sync)
      .where(held(state));
    // A stale worker cannot apply a connector-wide cooldown to a newer run.
    if (!current) return;
    if (code === 'rate_limited') {
      // A Salesforce quota applies to the shared connector, not just one object.
      await tx
        .update(sync)
        .set({
          errorCode: sql`CASE WHEN split_part(${sync.errorCode}, ':', 1) = 'rate_limited' THEN ${sync.errorCode} ELSE ${code} END`,
          nextAt: sql`greatest(${sync.nextAt}, ${new Date(Date.now() + retryMs)})`,
        })
        .where(or(isNull(sync.leaseUntil), lte(sync.leaseUntil, new Date())));
    }
    await tx
      .update(sync)
      .set({
        errorCode: sql`CASE WHEN split_part(${sync.errorCode}, ':', 1) = 'rate_limited' THEN ${sync.errorCode} ELSE ${code} END`,
        leaseToken: null,
        leaseUntil: null,
        nextAt: sql`CASE WHEN split_part(${sync.errorCode}, ':', 1) = 'rate_limited' THEN greatest(${sync.nextAt}, ${new Date(Date.now() + retryMs)}) ELSE ${new Date(Date.now() + retryMs)} END`,
        // Salesforce query locators can expire across sleeping/restarted processes.
        ...(state.cursor && code === 'request_rejected'
          ? { cursor: null }
          : {}),
      })
      .where(held(state));
  });
}
/** Renew only the current worker's live lease; never revive a superseded run. */
export async function renewCrmLease(state: CrmCheckpoint) {
  return withCrmSyncTransaction(async (tx) => {
    const rows = await tx
      .update(sync)
      .set({ leaseUntil: new Date(Date.now() + 120_000) })
      .where(held(state))
      .returning({ objectType: sync.objectType });
    return rows.length === 1;
  });
}
export async function queueCrmSync() {
  return withCrmSyncTransaction(async (tx) => {
    await tx
      .insert(sync)
      .values([{ objectType: 'Lead' }, { objectType: 'Opportunity' }])
      .onConflictDoNothing();
    const changed = await tx
      .update(sync)
      .set({ nextAt: new Date() })
      .where(
        and(
          or(isNull(sync.leaseUntil), lte(sync.leaseUntil, new Date())),
          or(
            isNull(sync.errorCode),
            sql`split_part(${sync.errorCode}, ':', 1) <> 'rate_limited'`,
            lte(sync.nextAt, new Date()),
          ),
        ),
      )
      .returning({ objectType: sync.objectType });
    return { requested: changed.length > 0 };
  });
}
