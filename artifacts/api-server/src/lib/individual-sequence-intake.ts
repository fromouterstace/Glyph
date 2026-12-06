import { createHash, randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import {
  glyphIndividualBatches as batches,
  glyphIndividualDrafts as drafts,
  glyphIndividualNotifications as notifications,
} from '@workspace/db';
import { withOwnerTransaction, type OwnerTransaction } from './owner-database';
import { selectedSalesforceLeads } from './salesforce-leads';
import { describedSalesforceObject } from './salesforce-field-metadata';
import { salesforceIdentity } from './salesforce-provider';
import { renderSequenceSteps } from './sequence-personalization';
import { salesforceSequenceFields } from './salesforce-sequence-copy';
import { requireIndividualReviewer } from './individual-sequence-access';
import {
  individualBatchInput,
  individualStageInput,
  IndividualSequenceError,
} from './individual-sequence-policy';
import {
  defaultIndividualSchedule,
  individualLeadTimeZone,
} from './individual-sequence-schedule';

export async function individualLocationFields() {
  const metadata = await describedSalesforceObject('Lead');
  const names = new Set(metadata.fields.map((field) => field.name));
  return ['City', 'State', 'Country'].filter((name) => names.has(name));
}
export async function lockIndividualBatch(
  tx: OwnerTransaction,
  ownerId: string,
  id: string,
) {
  const [row] = await tx
    .select()
    .from(batches)
    .where(and(eq(batches.id, id), eq(batches.ownerId, ownerId)))
    .for('update');
  if (!row)
    throw new IndividualSequenceError(
      404,
      'Individual sequence batch not found.',
    );
  assertActiveBatch(row);
  return row;
}
function assertActiveBatch(row: typeof batches.$inferSelect) {
  if (row.archivedAt)
    throw new IndividualSequenceError(
      409,
      'This batch was archived. Start a new batch with a new external key.',
    );
}
export async function readIndividualBatch(ownerId: string, id: string) {
  return withOwnerTransaction(ownerId, async (tx) => {
    const [row] = await tx
      .select()
      .from(batches)
      .where(and(eq(batches.id, id), eq(batches.ownerId, ownerId)));
    if (!row)
      throw new IndividualSequenceError(
        404,
        'Individual sequence batch not found.',
      );
    assertActiveBatch(row);
    return row;
  });
}

export async function startIndividualBatch(ownerId: string, value: unknown) {
  await requireIndividualReviewer(ownerId);
  const input = individualBatchInput.parse(value);
  const leadIds = input.leadIds.map((id) => id.slice(0, 15)).sort();
  if ((await salesforceIdentity()).organizationId !== input.organizationId)
    throw new IndividualSequenceError(
      409,
      'Salesforce organization changed. Start a new batch.',
    );
  // Serialize same-owner external keys before lookup; retries never create two batches.
  return withOwnerTransaction(ownerId, async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`${ownerId}:individual:${input.externalId}`}, 0))`,
    );
    const [existing] = await tx
      .select()
      .from(batches)
      .where(
        and(
          eq(batches.ownerId, ownerId),
          eq(batches.externalId, input.externalId),
        ),
      );
    if (existing) {
      assertActiveBatch(existing);
      if (
        existing.organizationId !== input.organizationId ||
        JSON.stringify(existing.leadIds) !== JSON.stringify(leadIds) ||
        (input.batchName !== undefined &&
          existing.batchName !== input.batchName)
      )
        throw new IndividualSequenceError(
          409,
          'This batch key is already bound to a different Lead selection.',
        );
      return existing;
    }
    const [row] = await tx
      .insert(batches)
      .values({
        id: randomUUID(),
        ownerId,
        externalId: input.externalId,
        batchName: input.batchName ?? null,
        organizationId: input.organizationId,
        leadIds,
      })
      .returning();
    return row;
  });
}

export async function stageIndividualDrafts(ownerId: string, value: unknown) {
  await requireIndividualReviewer(ownerId);
  const input = individualStageInput.parse(value);
  const batch = await readIndividualBatch(ownerId, input.batchId);
  const manifest = new Set(batch.leadIds);
  if (input.drafts.some((draft) => !manifest.has(draft.leadId.slice(0, 15))))
    throw new IndividualSequenceError(
      409,
      'Every draft must match a Lead in this batch.',
    );
  const leads = await selectedSalesforceLeads(
    input.drafts.map((draft) => draft.leadId),
    batch.organizationId,
    await individualLocationFields(),
  );
  const prepared = input.drafts.map((draft) => {
    const lead = leads.find(
      (candidate) => candidate.id.slice(0, 15) === draft.leadId.slice(0, 15),
    )!;
    const steps = renderSequenceSteps(
      draft.steps.map((step) => ({
        subject: step.subject,
        body: step.body,
        delayHours: step.delayDays * 24,
      })),
      salesforceSequenceFields(lead),
      { requireResolved: true },
    );
    const zone = individualLeadTimeZone({
      city: lead.salesforceFields?.city,
      state: lead.salesforceFields?.state,
      country: lead.salesforceFields?.country,
    });
    // Hash the submitted content, not computed dates: retries on a later day stay idempotent.
    const payloadHash = createHash('sha256')
      .update(
        JSON.stringify({
          ...draft,
          leadId: draft.leadId.slice(0, 15),
        }),
      )
      .digest('hex');
    const schedules = defaultIndividualSchedule(
      draft.steps.map((step) => step.delayDays),
      zone.timeZone,
    );
    return {
      id: randomUUID(),
      ownerId,
      batchId: batch.id,
      leadId: draft.leadId.slice(0, 15),
      email: lead.email,
      firstName: lead.firstName,
      lastName: lead.lastName,
      company: lead.company,
      timeZone: zone.timeZone,
      timeZoneSource: zone.source,
      researchSummary: draft.researchSummary,
      researchSources: draft.researchSources,
      payloadHash,
      steps: steps.map((step, index) => ({
        subject: step.subject,
        body: step.body,
        ...schedules[index],
      })),
    };
  });
  return withOwnerTransaction(ownerId, async (tx) => {
    const current = await lockIndividualBatch(tx, ownerId, batch.id);
    const prior = await tx
      .select()
      .from(drafts)
      .where(and(eq(drafts.ownerId, ownerId), eq(drafts.batchId, batch.id)));
    const existing = new Map(prior.map((draft) => [draft.leadId, draft]));
    for (const draft of prepared) {
      const earlier = existing.get(draft.leadId);
      if (earlier && earlier.payloadHash !== draft.payloadHash)
        throw new IndividualSequenceError(
          409,
          `Different copy already exists for Lead ${draft.leadId}. Use a new batch.`,
        );
      if (!earlier && current.status !== 'open')
        throw new IndividualSequenceError(
          409,
          'This batch is complete and cannot accept new drafts.',
        );
    }
    const additions = prepared.filter((draft) => !existing.has(draft.leadId));
    if (additions.length) await tx.insert(drafts).values(additions);
    return {
      batchId: batch.id,
      accepted: additions.length,
      alreadyStaged: prepared.length - additions.length,
      stagedCount: prior.length + additions.length,
      expectedCount: batch.leadIds.length,
    };
  });
}

export async function completeIndividualBatch(ownerId: string, id: string) {
  await requireIndividualReviewer(ownerId);
  return withOwnerTransaction(ownerId, async (tx) => {
    const batch = await lockIndividualBatch(tx, ownerId, id);
    const rows = await tx
      .select({ leadId: drafts.leadId })
      .from(drafts)
      .where(and(eq(drafts.ownerId, ownerId), eq(drafts.batchId, id)));
    const ids = new Set(rows.map((row) => row.leadId));
    if (
      batch.leadIds.some((leadId) => !ids.has(leadId)) ||
      rows.length !== batch.leadIds.length
    )
      throw new IndividualSequenceError(
        409,
        `${rows.length}/${batch.leadIds.length} Lead drafts received. Submit the missing drafts before completing.`,
      );
    if (batch.status === 'open') {
      await tx
        .update(batches)
        .set({ status: 'complete', completedAt: new Date() })
        .where(eq(batches.id, id));
      await tx
        .insert(notifications)
        .values(
          (['email', 'slack'] as const).map((channel) => ({
            id: randomUUID(),
            ownerId,
            batchId: id,
            channel,
          })),
        )
        .onConflictDoNothing();
    }
    return {
      batchId: id,
      status: 'complete',
      draftCount: rows.length,
      alreadyComplete: batch.status === 'complete',
    };
  });
}
