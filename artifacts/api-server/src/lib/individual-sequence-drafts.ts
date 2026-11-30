import { createHash, randomUUID } from 'node:crypto';
import {
  and,
  desc,
  eq,
  inArray,
} from 'drizzle-orm';
import {
  glyphContacts,
  glyphSequenceDraftBatches,
  glyphSequenceDraftNotifications,
  glyphSequenceDrafts,
  glyphSequenceEnrollments,
  glyphSequences,
  type IndividualSequenceDraftStep,
  type SequenceStep,
} from '@workspace/db';
import { selectedSalesforceLeads } from './salesforce-leads';
import { describedSalesforceObject } from './salesforce-field-metadata';
import { salesforceIdentity } from './salesforce-provider';
import { salesforceSequenceFields } from './salesforce-sequence-copy';
import {
  PersonalizationError,
  referencedSalesforceFields,
  renderSequenceSteps,
} from './sequence-personalization';
import { withOwnerTransaction } from './owner-database';
import { requireSequenceDraftReviewer, SequenceDraftError } from './sequence-draft-auth';
import {
  defaultIndividualStepSchedules,
  localSequenceTimeToUtc,
  resolveSequenceTimeZone,
} from './sequence-timezone';
import { prepareSequenceEnrollment } from './sequence-enrollment';

const salesforceLeadId = /^00Q[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?$/;
const salesforceOrgId = /^[a-zA-Z0-9]{15}(?:[a-zA-Z0-9]{3})?$/;
const locationFieldNames = ['City', 'State', 'Country'] as const;
const ACTIVE_ENROLLMENT_STATES = ['active', 'processing', 'paused'] as const;

export type DraftCopyStep = {
  subject: string;
  body: string;
  delayHours: number;
};
export type StagedLeadSequence = {
  leadId: string;
  steps: DraftCopyStep[];
  researchSummary?: string;
  researchSources?: string[];
};

function safeHash(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function normalizedIds(ids: string[]) {
  return ids.map((id) => id.slice(0, 15)).sort();
}

function validateBatchIdentity(input: {
  externalBatchId: string;
  organizationId: string;
  leadIds: string[];
}) {
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      input.externalBatchId,
    ) ||
    !salesforceOrgId.test(input.organizationId) ||
    input.leadIds.length < 1 ||
    input.leadIds.length > 200 ||
    input.leadIds.some((id) => !salesforceLeadId.test(id)) ||
    new Set(normalizedIds(input.leadIds)).size !== input.leadIds.length
  )
    throw new SequenceDraftError(
      400,
      'Provide a batch ID and 1–200 distinct Salesforce Lead IDs from one organization.',
    );
}

async function readableLocationFields() {
  const metadata = await describedSalesforceObject('Lead');
  const readable = new Set(
    metadata.fields.map((field) => field.name.toLowerCase()),
  );
  return locationFieldNames.filter((name) => readable.has(name.toLowerCase()));
}

async function validateSalesforceLeads(
  leadIds: string[],
  organizationId: string,
  extraFields: string[] = [],
) {
  const result = [];
  for (let offset = 0; offset < leadIds.length; offset += 50) {
    result.push(
      ...(await selectedSalesforceLeads(
        leadIds.slice(offset, offset + 50),
        organizationId,
        extraFields,
      )),
    );
  }
  return result;
}

export async function startIndividualSequenceBatch(
  ownerId: string,
  input: {
    externalBatchId: string;
    organizationId: string;
    leadIds: string[];
  },
) {
  await requireSequenceDraftReviewer(ownerId);
  validateBatchIdentity(input);
  const identity = await salesforceIdentity();
  if (identity.organizationId !== input.organizationId)
    throw new SequenceDraftError(
      409,
      'The selected Salesforce organization changed. Reconnect Salesforce and start a new batch.',
    );
  await validateSalesforceLeads(
    input.leadIds,
    input.organizationId,
    await readableLocationFields(),
  );

  const leadIds = [...input.leadIds];
  const leadIdsHash = safeHash(normalizedIds(leadIds));
  return withOwnerTransaction(ownerId, async (tx) => {
    const [existing] = await tx
      .select()
      .from(glyphSequenceDraftBatches)
      .where(
        and(
          eq(glyphSequenceDraftBatches.ownerId, ownerId),
          eq(
            glyphSequenceDraftBatches.externalBatchId,
            input.externalBatchId,
          ),
        ),
      )
      .for('update')
      .limit(1);
    if (existing) {
      if (
        existing.organizationId !== input.organizationId ||
        existing.leadIdsHash !== leadIdsHash
      )
        throw new SequenceDraftError(
          409,
          'This batch ID is already bound to a different Salesforce selection.',
        );
      return {
        batchId: existing.id,
        expectedCount: existing.leadIds.length,
        status: existing.status,
        alreadyStarted: true,
      };
    }
    const batchId = randomUUID();
    await tx.insert(glyphSequenceDraftBatches).values({
      id: batchId,
      ownerId,
      externalBatchId: input.externalBatchId,
      organizationId: input.organizationId,
      leadIds,
      leadIdsHash,
    });
    return {
      batchId,
      expectedCount: leadIds.length,
      status: 'open',
      alreadyStarted: false,
    };
  });
}

function validateDraftContent(draft: StagedLeadSequence) {
  if (
    !salesforceLeadId.test(draft.leadId) ||
    draft.steps.length < 1 ||
    draft.steps.length > 12 ||
    draft.steps.some(
      (step) =>
        !step.subject.trim() ||
        step.subject.length > 998 ||
        !step.body.trim() ||
        step.body.length > 20_000 ||
        !Number.isInteger(step.delayHours) ||
        step.delayHours < 0 ||
        step.delayHours > 8760,
    ) ||
    (draft.researchSummary?.length ?? 0) > 4_000 ||
    (draft.researchSources?.length ?? 0) > 10
  )
    throw new SequenceDraftError(
      400,
      'Each lead needs 1–12 valid email steps, with bounded research notes and source links.',
    );

  const sources = (draft.researchSources ?? []).map((source) => {
    let url: URL;
    try {
      url = new URL(source);
    } catch {
      throw new SequenceDraftError(400, 'Research sources must be HTTPS URLs.');
    }
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      source.length > 2048
    )
      throw new SequenceDraftError(400, 'Research sources must be HTTPS URLs.');
    return url.href;
  });
  return { ...draft, researchSources: [...new Set(sources)] };
}

export async function stageIndividualSequenceDrafts(
  ownerId: string,
  batchId: string,
  draftInputs: StagedLeadSequence[],
) {
  await requireSequenceDraftReviewer(ownerId);
  if (
    !/^[0-9a-f-]{36}$/i.test(batchId) ||
    draftInputs.length < 1 ||
    draftInputs.length > 25
  )
    throw new SequenceDraftError(
      400,
      'Provide a batch ID and 1–25 individual drafts per request.',
    );
  const inputs = draftInputs.map(validateDraftContent);
  if (
    new Set(inputs.map((draft) => draft.leadId.slice(0, 15))).size !==
    inputs.length
  )
    throw new SequenceDraftError(
      400,
      'A lead can appear only once in each draft submission.',
    );

  const [batch] = await withOwnerTransaction(ownerId, (tx) =>
    tx
      .select()
      .from(glyphSequenceDraftBatches)
      .where(
        and(
          eq(glyphSequenceDraftBatches.id, batchId),
          eq(glyphSequenceDraftBatches.ownerId, ownerId),
        ),
      )
      .limit(1),
  );
  if (!batch) throw new SequenceDraftError(404, 'Draft batch not found.');
  if (batch.status !== 'open')
    throw new SequenceDraftError(
      409,
      'This batch is already complete and cannot accept more drafts.',
    );
  const expectedIds = new Set(normalizedIds(batch.leadIds));
  if (inputs.some((draft) => !expectedIds.has(draft.leadId.slice(0, 15))))
    throw new SequenceDraftError(
      409,
      'Every draft must match a Lead ID in the batch manifest.',
    );

  const copySteps = inputs.flatMap((draft) => draft.steps);
  let referencedFields: string[];
  try {
    referencedFields = referencedSalesforceFields(
      copySteps as SequenceStep[],
    );
  } catch {
    throw new SequenceDraftError(400, 'The sequence copy contains invalid fields.');
  }
  const locationFields = await readableLocationFields();
  const extraFields = [...new Set([...referencedFields, ...locationFields])];
  const leads = await validateSalesforceLeads(
    inputs.map((draft) => draft.leadId),
    batch.organizationId,
    extraFields,
  );
  const leadById = new Map(leads.map((lead) => [lead.id.slice(0, 15), lead]));
  const prepared = inputs.map((draft) => {
    const lead = leadById.get(draft.leadId.slice(0, 15));
    if (!lead || lead.disabledReason)
      throw new SequenceDraftError(
        409,
        'A Salesforce Lead is missing, converted, opted out or not eligible to contact.',
      );
    let rendered: SequenceStep[];
    try {
      rendered = renderSequenceSteps(
        draft.steps as SequenceStep[],
        salesforceSequenceFields(lead),
        { requireResolved: true },
      );
    } catch (error) {
      if (error instanceof PersonalizationError)
        throw new SequenceDraftError(409, error.message);
      throw error;
    }
    const location = {
      city: lead.salesforceFields?.city,
      state: lead.salesforceFields?.state,
      country: lead.salesforceFields?.country,
    };
    const timezone = resolveSequenceTimeZone(location);
    const schedules = defaultIndividualStepSchedules(
      rendered.map((step) => step.delayHours),
      timezone.timeZone,
    );
    const steps: IndividualSequenceDraftStep[] = rendered.map(
      (step, index) => ({
        subject: step.subject,
        body: step.body,
        delayHours: step.delayHours,
        sendDate: schedules[index].sendDate,
        sendTime: schedules[index].sendTime,
      }),
    );
    const canonical = {
      leadId: lead.id,
      recipientEmail: lead.email,
      steps,
      researchSummary: draft.researchSummary?.trim() ?? '',
      researchSources: draft.researchSources ?? [],
    };
    return {
      id: randomUUID(),
      ownerId,
      batchId,
      salesforceLeadId: lead.id,
      recipientEmail: lead.email,
      firstName: lead.firstName,
      lastName: lead.lastName,
      company: lead.company,
      timeZone: timezone.timeZone,
      timeZoneSource: timezone.source,
      researchSummary: canonical.researchSummary,
      researchSources: canonical.researchSources,
      steps,
      payloadHash: safeHash(canonical),
    };
  });

  return withOwnerTransaction(ownerId, async (tx) => {
    const [lockedBatch] = await tx
      .select()
      .from(glyphSequenceDraftBatches)
      .where(
        and(
          eq(glyphSequenceDraftBatches.id, batchId),
          eq(glyphSequenceDraftBatches.ownerId, ownerId),
        ),
      )
      .for('update')
      .limit(1);
    if (!lockedBatch || lockedBatch.status !== 'open')
      throw new SequenceDraftError(
        409,
        'This batch is no longer accepting drafts.',
      );
    const existing = await tx
      .select({
        salesforceLeadId: glyphSequenceDrafts.salesforceLeadId,
        payloadHash: glyphSequenceDrafts.payloadHash,
      })
      .from(glyphSequenceDrafts)
      .where(
        and(
          eq(glyphSequenceDrafts.ownerId, ownerId),
          eq(glyphSequenceDrafts.batchId, batchId),
          inArray(
            glyphSequenceDrafts.salesforceLeadId,
            prepared.map((draft) => draft.salesforceLeadId),
          ),
        ),
      );
    const prior = new Map(
      existing.map((draft) => [
        draft.salesforceLeadId.slice(0, 15),
        draft.payloadHash,
      ]),
    );
    for (const draft of prepared) {
      const earlier = prior.get(draft.salesforceLeadId.slice(0, 15));
      if (earlier && earlier !== draft.payloadHash)
        throw new SequenceDraftError(
          409,
          'A lead already has different copy in this batch. Start a new batch to replace it.',
        );
    }
    const newDrafts = prepared.filter(
      (draft) => !prior.has(draft.salesforceLeadId.slice(0, 15)),
    );
    if (newDrafts.length)
      await tx.insert(glyphSequenceDrafts).values(newDrafts);
    return {
      batchId,
      accepted: prepared.length,
      stagedCount: prior.size + newDrafts.length,
      expectedCount: lockedBatch.leadIds.length,
      complete: false,
      alreadyStaged: prepared.length - newDrafts.length,
    };
  });
}

export async function completeIndividualSequenceBatch(
  ownerId: string,
  batchId: string,
) {
  await requireSequenceDraftReviewer(ownerId);
  if (!/^[0-9a-f-]{36}$/i.test(batchId))
    throw new SequenceDraftError(400, 'Provide a valid batch ID.');
  return withOwnerTransaction(ownerId, async (tx) => {
    const [batch] = await tx
      .select()
      .from(glyphSequenceDraftBatches)
      .where(
        and(
          eq(glyphSequenceDraftBatches.id, batchId),
          eq(glyphSequenceDraftBatches.ownerId, ownerId),
        ),
      )
      .for('update')
      .limit(1);
    if (!batch) throw new SequenceDraftError(404, 'Draft batch not found.');
    if (batch.status === 'complete')
      return {
        batchId,
        status: 'complete',
        stagedCount: batch.leadIds.length,
        expectedCount: batch.leadIds.length,
        alreadyComplete: true,
      };
    const drafts = await tx
      .select({ salesforceLeadId: glyphSequenceDrafts.salesforceLeadId })
      .from(glyphSequenceDrafts)
      .where(
        and(
          eq(glyphSequenceDrafts.ownerId, ownerId),
          eq(glyphSequenceDrafts.batchId, batchId),
        ),
      );
    const stagedIds = new Set(drafts.map((draft) => draft.salesforceLeadId.slice(0, 15)));
    const missing = batch.leadIds.filter(
      (id) => !stagedIds.has(id.slice(0, 15)),
    ).length;
    if (missing || drafts.length !== batch.leadIds.length)
      throw new SequenceDraftError(
        409,
        `Batch is incomplete: ${missing} of ${batch.leadIds.length} lead drafts are still missing.`,
      );
    await tx
      .update(glyphSequenceDraftBatches)
      .set({ status: 'complete', completedAt: new Date() })
      .where(
        and(
          eq(glyphSequenceDraftBatches.id, batchId),
          eq(glyphSequenceDraftBatches.ownerId, ownerId),
          eq(glyphSequenceDraftBatches.status, 'open'),
        ),
      );
    const notifications = (['email', 'slack'] as const).map((channel) => ({
      id: randomUUID(),
      ownerId,
      batchId,
      channel,
      rfcMessageId: `${randomUUID()}@glyph.mail`,
    }));
    await tx
      .insert(glyphSequenceDraftNotifications)
      .values(notifications)
      .onConflictDoNothing();
    return {
      batchId,
      status: 'complete',
      stagedCount: drafts.length,
      expectedCount: batch.leadIds.length,
      alreadyComplete: false,
    };
  });
}

function draftSummary(row: typeof glyphSequenceDrafts.$inferSelect) {
  return {
    id: row.id,
    batchId: row.batchId,
    salesforceLeadId: row.salesforceLeadId,
    recipientEmail: row.recipientEmail,
    contactName: [row.firstName, row.lastName].filter(Boolean).join(' '),
    company: row.company,
    timeZone: row.timeZone,
    timeZoneSource: row.timeZoneSource,
    firstSendDate: row.steps[0]?.sendDate ?? '',
    firstSendTime: row.steps[0]?.sendTime ?? '',
    status: row.status,
    revision: row.revision,
    createdAt: row.createdAt,
    approvedAt: row.approvedAt,
    enrollmentId: row.enrollmentId,
  };
}

export async function listIndividualSequenceDrafts(
  ownerId: string,
  input: { status?: string; offset?: number } = {},
) {
  await requireSequenceDraftReviewer(ownerId);
  const offset = input.offset ?? 0;
  if (!Number.isInteger(offset) || offset < 0 || offset > 20_000)
    throw new SequenceDraftError(400, 'Choose a valid page of drafts.');
  const status =
    input.status === 'approved' || input.status === 'pending_review'
      ? input.status
      : undefined;
  return withOwnerTransaction(ownerId, async (tx) => {
    const predicate = and(
      eq(glyphSequenceDrafts.ownerId, ownerId),
      ...(status ? [eq(glyphSequenceDrafts.status, status)] : []),
    );
    const rows = await tx
      .select()
      .from(glyphSequenceDrafts)
      .where(predicate)
      .orderBy(desc(glyphSequenceDrafts.createdAt), desc(glyphSequenceDrafts.id))
      .limit(26)
      .offset(offset);
    return {
      drafts: rows.slice(0, 25).map(draftSummary),
      nextOffset: rows.length > 25 ? offset + 25 : null,
    };
  });
}

export async function getIndividualSequenceDraft(
  ownerId: string,
  id: string,
) {
  await requireSequenceDraftReviewer(ownerId);
  if (!/^[0-9a-f-]{36}$/i.test(id))
    throw new SequenceDraftError(400, 'Invalid sequence draft ID.');
  const [row] = await withOwnerTransaction(ownerId, (tx) =>
    tx
      .select()
      .from(glyphSequenceDrafts)
      .where(
        and(
          eq(glyphSequenceDrafts.ownerId, ownerId),
          eq(glyphSequenceDrafts.id, id),
        ),
      )
      .limit(1),
  );
  if (!row) throw new SequenceDraftError(404, 'Sequence draft not found.');
  return {
    ...draftSummary(row),
    researchSummary: row.researchSummary,
    researchSources: row.researchSources,
    steps: row.steps,
  };
}

function validateReviewedSteps(
  steps: IndividualSequenceDraftStep[],
  timeZone: string,
) {
  if (steps.length < 1 || steps.length > 12)
    throw new SequenceDraftError(400, 'A draft needs 1–12 email steps.');
  const scheduled = steps.map((step) => {
    if (
      !step.subject.trim() ||
      step.subject.length > 998 ||
      !step.body.trim() ||
      step.body.length > 20_000 ||
      !Number.isInteger(step.delayHours) ||
      step.delayHours < 0 ||
      step.delayHours > 8760
    )
      throw new SequenceDraftError(
        400,
        'Every email needs a subject, body and valid delay.',
      );
    try {
      return localSequenceTimeToUtc(
        step.sendDate,
        step.sendTime,
        timeZone,
      );
    } catch (error) {
      throw new SequenceDraftError(
        400,
        error instanceof Error
          ? error.message
          : 'Choose a valid send time in the lead timezone.',
      );
    }
  });
  if (
    scheduled.some((date) => Date.parse(date) <= Date.now()) ||
    scheduled.some(
      (date, index) =>
        index > 0 && Date.parse(date) <= Date.parse(scheduled[index - 1]),
    )
  )
    throw new SequenceDraftError(
      409,
      'All send times must be in the future and each step must follow the previous step.',
    );
  return scheduled;
}

export async function updateIndividualSequenceDraft(
  ownerId: string,
  id: string,
  input: { revision: number; steps: IndividualSequenceDraftStep[] },
) {
  await requireSequenceDraftReviewer(ownerId);
  if (
    !/^[0-9a-f-]{36}$/i.test(id) ||
    !Number.isInteger(input.revision) ||
    input.revision < 1
  )
    throw new SequenceDraftError(400, 'Provide a draft revision and valid ID.');
  return withOwnerTransaction(ownerId, async (tx) => {
    const [draft] = await tx
      .select()
      .from(glyphSequenceDrafts)
      .where(
        and(
          eq(glyphSequenceDrafts.id, id),
          eq(glyphSequenceDrafts.ownerId, ownerId),
        ),
      )
      .for('update')
      .limit(1);
    if (!draft) throw new SequenceDraftError(404, 'Sequence draft not found.');
    if (draft.status !== 'pending_review')
      throw new SequenceDraftError(
        409,
        'An approved sequence draft cannot be edited.',
      );
    if (draft.revision !== input.revision)
      throw new SequenceDraftError(
        409,
        'This draft changed in another tab. Refresh it before editing.',
      );
    validateReviewedSteps(input.steps, draft.timeZone);
    const [updated] = await tx
      .update(glyphSequenceDrafts)
      .set({
        steps: input.steps,
        revision: draft.revision + 1,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(glyphSequenceDrafts.id, id),
          eq(glyphSequenceDrafts.ownerId, ownerId),
          eq(glyphSequenceDrafts.status, 'pending_review'),
          eq(glyphSequenceDrafts.revision, input.revision),
        ),
      )
      .returning();
    if (!updated)
      throw new SequenceDraftError(
        409,
        'This draft changed in another tab. Refresh it before editing.',
      );
    return {
      ...draftSummary(updated),
      researchSummary: updated.researchSummary,
      researchSources: updated.researchSources,
      steps: updated.steps,
    };
  });
}

export async function approveIndividualSequenceDraft(
  ownerId: string,
  reviewerId: string,
  id: string,
  input: { revision: number; permissionConfirmed: boolean },
  origin: string,
) {
  await requireSequenceDraftReviewer(reviewerId);
  if (ownerId !== reviewerId)
    throw new SequenceDraftError(
      403,
      'Individual sequence review is limited to the designated owner account.',
    );
  if (
    !/^[0-9a-f-]{36}$/i.test(id) ||
    !Number.isInteger(input.revision) ||
    input.revision < 1 ||
    input.permissionConfirmed !== true
  )
    throw new SequenceDraftError(
      400,
      'Confirm permission to contact this lead and provide the current draft revision.',
    );
  const [initial] = await withOwnerTransaction(ownerId, (tx) =>
    tx
      .select()
      .from(glyphSequenceDrafts)
      .where(
        and(
          eq(glyphSequenceDrafts.id, id),
          eq(glyphSequenceDrafts.ownerId, ownerId),
        ),
      )
      .limit(1),
  );
  if (!initial) throw new SequenceDraftError(404, 'Sequence draft not found.');
  if (initial.status === 'approved' && initial.enrollmentId)
    return {
      ...draftSummary(initial),
      researchSummary: initial.researchSummary,
      researchSources: initial.researchSources,
      steps: initial.steps,
      alreadyApproved: true,
    };
  if (initial.revision !== input.revision)
    throw new SequenceDraftError(
      409,
      'This draft changed in another tab. Refresh it before approval.',
    );
  const [batch] = await withOwnerTransaction(ownerId, (tx) =>
    tx
      .select()
      .from(glyphSequenceDraftBatches)
      .where(
        and(
          eq(glyphSequenceDraftBatches.id, initial.batchId),
          eq(glyphSequenceDraftBatches.ownerId, ownerId),
        ),
      )
      .limit(1),
  );
  if (!batch || batch.status !== 'complete')
    throw new SequenceDraftError(
      409,
      'Finish pushing the entire Claude batch before approving its drafts.',
    );
  const extraFields = await readableLocationFields();
  const [lead] = await selectedSalesforceLeads(
    [initial.salesforceLeadId],
    batch.organizationId,
    extraFields,
  );
  if (
    !lead ||
    lead.disabledReason ||
    lead.email.toLowerCase() !== initial.recipientEmail.toLowerCase()
  )
    throw new SequenceDraftError(
      409,
      'This Salesforce Lead is no longer eligible or its email changed. Refresh the Salesforce record before approving.',
    );
  const sender = await prepareSequenceEnrollment(ownerId, origin);
  const scheduledAt = validateReviewedSteps(initial.steps, initial.timeZone);
  const steps: SequenceStep[] = initial.steps.map((step, index) => ({
    subject: step.subject,
    body: step.body,
    delayHours: step.delayHours,
    scheduledAt: scheduledAt[index],
  }));
  const name = `Individual: ${[initial.firstName, initial.lastName].filter(Boolean).join(' ') || initial.recipientEmail}`.slice(
    0,
    120,
  );

  return withOwnerTransaction(ownerId, async (tx) => {
    const [draft] = await tx
      .select()
      .from(glyphSequenceDrafts)
      .where(
        and(
          eq(glyphSequenceDrafts.id, id),
          eq(glyphSequenceDrafts.ownerId, ownerId),
        ),
      )
      .for('update')
      .limit(1);
    if (!draft) throw new SequenceDraftError(404, 'Sequence draft not found.');
    if (draft.status === 'approved' && draft.enrollmentId)
      return {
        ...draftSummary(draft),
        researchSummary: draft.researchSummary,
        researchSources: draft.researchSources,
        steps: draft.steps,
        alreadyApproved: true,
      };
    if (draft.status !== 'pending_review' || draft.revision !== input.revision)
      throw new SequenceDraftError(
        409,
        'This draft changed or is no longer awaiting review.',
      );
    const [existingEnrollment] = await tx
      .select({ id: glyphSequenceEnrollments.id })
      .from(glyphSequenceEnrollments)
      .where(
        and(
          eq(glyphSequenceEnrollments.ownerId, ownerId),
          eq(
            glyphSequenceEnrollments.contactEmail,
            draft.recipientEmail.toLowerCase(),
          ),
          inArray(glyphSequenceEnrollments.status, [
            ...ACTIVE_ENROLLMENT_STATES,
          ]),
        ),
      )
      .limit(1);
    if (existingEnrollment)
      throw new SequenceDraftError(
        409,
        'This lead already has an active or paused sequence. Finish or pause that enrollment before approving another.',
      );

    await tx
      .insert(glyphContacts)
      .values({
        id: randomUUID(),
        ownerId,
        firstName: lead.firstName,
        lastName: lead.lastName,
        email: lead.email,
        emailSuffix: lead.email.split('@')[1],
      })
      .onConflictDoNothing();
    const [contact] = await tx
      .select({ email: glyphContacts.email })
      .from(glyphContacts)
      .where(
        and(
          eq(glyphContacts.ownerId, ownerId),
          eq(glyphContacts.email, lead.email),
        ),
      )
      .limit(1);
    if (!contact)
      throw new SequenceDraftError(
        409,
        'The Salesforce Lead could not be linked to a Glyph contact.',
      );

    const sequenceId = randomUUID();
    const enrollmentId = randomUUID();
    await tx.insert(glyphSequences).values({
      id: sequenceId,
      ownerId,
      name,
      steps,
      status: 'active',
    });
    await tx.insert(glyphSequenceEnrollments).values({
      id: enrollmentId,
      ownerId,
      sequenceId,
      contactEmail: lead.email,
      contactName: [lead.firstName, lead.lastName].filter(Boolean).join(' '),
      mailboxEmail: sender.mailboxEmail,
      origin: sender.publicOrigin,
      steps,
      status: 'active',
      nextAt: new Date(scheduledAt[0]),
    });
    const [approved] = await tx
      .update(glyphSequenceDrafts)
      .set({
        status: 'approved',
        approvedBy: reviewerId,
        approvedAt: new Date(),
        permissionConfirmedAt: new Date(),
        sequenceId,
        enrollmentId,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(glyphSequenceDrafts.id, id),
          eq(glyphSequenceDrafts.ownerId, ownerId),
          eq(glyphSequenceDrafts.status, 'pending_review'),
          eq(glyphSequenceDrafts.revision, input.revision),
        ),
      )
      .returning();
    if (!approved)
      throw new SequenceDraftError(
        409,
        'This draft changed during approval. Refresh and try again.',
      );
    return {
      ...draftSummary(approved),
      researchSummary: approved.researchSummary,
      researchSources: approved.researchSources,
      steps: approved.steps,
      alreadyApproved: false,
    };
  });
}
