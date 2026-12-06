import { randomUUID } from 'node:crypto';
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import {
  glyphContacts,
  glyphIndividualBatches as batches,
  glyphIndividualDrafts as drafts,
  glyphIndividualNotifications as notifications,
  glyphSequenceEnrollments,
  glyphSequences,
} from '@workspace/db';
import { withOwnerTransaction, type OwnerTransaction } from './owner-database';
import { requireIndividualReviewer } from './individual-sequence-access';
import {
  assertIndividualRevision,
  individualApproveInput,
  individualEditInput,
  IndividualSequenceError,
} from './individual-sequence-policy';
import {
  individualLeadTimeZone,
  resolveIndividualSchedules,
} from './individual-sequence-schedule';
import { selectedSalesforceLeads } from './salesforce-leads';
import { prepareSequenceEnrollment } from './sequence-enrollment';
import { renderSequenceSteps } from './sequence-personalization';
import { logger } from './logger';

async function approvalPreflight<T>(
  stage: 'salesforce' | 'mailbox',
  read: () => Promise<T>,
) {
  const started = performance.now();
  let outcome = 'failed';
  try {
    const result = await read();
    outcome = 'completed';
    return result;
  } finally {
    logger.info(
      {
        operation: 'individual_approval_preflight',
        stage,
        outcome,
        durationMs: Math.round(performance.now() - started),
      },
      'Individual approval preflight timing',
    );
  }
}

function reviewedSchedules(
  steps: { sendDate: string; sendTime: string }[],
  zone: string,
) {
  try {
    return resolveIndividualSchedules(steps, zone);
  } catch (error) {
    throw new IndividualSequenceError(
      409,
      error instanceof Error
        ? error.message
        : 'Choose a valid future schedule.',
    );
  }
}

export async function readIndividualDraft(
  tx: OwnerTransaction,
  ownerId: string,
  id: string,
  lock = false,
) {
  const query = tx
    .select()
    .from(drafts)
    .where(
      and(
        eq(drafts.ownerId, ownerId),
        eq(drafts.id, id),
        isNull(drafts.archivedAt),
      ),
    );
  const [row] = await (lock ? query.for('update') : query);
  if (!row)
    throw new IndividualSequenceError(
      404,
      'Individual sequence draft not found.',
    );
  const [batch] = await tx
    .select({ batchName: batches.batchName })
    .from(batches)
    .where(and(eq(batches.ownerId, ownerId), eq(batches.id, row.batchId)));
  return { ...row, batchName: batch?.batchName ?? 'Individual lead cohort' };
}
export async function listIndividualDrafts(
  ownerId: string,
  status: string,
  offset: number,
) {
  await requireIndividualReviewer(ownerId);
  if (
    !['pending_review', 'approved'].includes(status) ||
    !Number.isInteger(offset) ||
    offset < 0 ||
    offset > 20_000
  )
    throw new IndividualSequenceError(
      400,
      'Choose a valid draft status and page.',
    );
  return withOwnerTransaction(ownerId, async (tx) => {
    const rows = await tx
      .select({ draft: drafts, batchName: batches.batchName })
      .from(drafts)
      .innerJoin(
        batches,
        and(
          eq(batches.ownerId, drafts.ownerId),
          eq(batches.id, drafts.batchId),
        ),
      )
      .where(
        and(
          eq(drafts.ownerId, ownerId),
          eq(drafts.status, status),
          isNull(drafts.archivedAt),
        ),
      )
      .orderBy(desc(drafts.createdAt), desc(drafts.id))
      .limit(26)
      .offset(offset);
    const alerts = await tx
      .select({
        batchId: notifications.batchId,
        channel: notifications.channel,
        status: notifications.status,
        lastError: notifications.lastError,
      })
      .from(notifications)
      .innerJoin(batches, eq(batches.id, notifications.batchId))
      .where(
        and(
          eq(notifications.ownerId, ownerId),
          eq(batches.ownerId, ownerId),
          isNull(batches.archivedAt),
        ),
      )
      .orderBy(desc(notifications.updatedAt))
      .limit(50);
    return {
      drafts: rows.slice(0, 25).map(({ draft, batchName }) => ({
        ...draft,
        batchName: batchName ?? 'Individual lead cohort',
      })),
      nextOffset: rows.length > 25 ? offset + 25 : null,
      notifications: alerts,
    };
  });
}
export async function getIndividualDraft(ownerId: string, id: string) {
  await requireIndividualReviewer(ownerId);
  return withOwnerTransaction(ownerId, async (tx) => {
    const draft = await readIndividualDraft(tx, ownerId, id);
    const [batch] = await tx
      .select({ status: batches.status, batchName: batches.batchName })
      .from(batches)
      .where(and(eq(batches.ownerId, ownerId), eq(batches.id, draft.batchId)));
    return {
      draft: {
        ...draft,
        batchName: batch.batchName ?? 'Individual lead cohort',
      },
      batchStatus: batch.status,
    };
  });
}
export async function editIndividualDraft(
  ownerId: string,
  id: string,
  value: unknown,
) {
  await requireIndividualReviewer(ownerId);
  const input = individualEditInput.parse(value);
  return withOwnerTransaction(ownerId, async (tx) => {
    const draft = await readIndividualDraft(tx, ownerId, id, true);
    assertIndividualRevision(draft, input.revision);
    reviewedSchedules(input.steps, draft.timeZone);
    // Reject unresolved merge tokens rather than silently rewriting reviewed copy.
    renderSequenceSteps(
      input.steps.map((step) => ({ ...step, delayHours: 0 })),
      {
        firstName: '',
        lastName: '',
        fullName: '',
        company: '',
        email: '',
      },
      { requireResolved: true },
    );
    const [updated] = await tx
      .update(drafts)
      .set({
        steps: input.steps,
        revision: draft.revision + 1,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(drafts.id, id),
          eq(drafts.ownerId, ownerId),
          eq(drafts.revision, input.revision),
        ),
      )
      .returning();
    return { ...updated, batchName: draft.batchName };
  });
}

async function approvalContext(
  ownerId: string,
  draft: Awaited<ReturnType<typeof readIndividualDraft>>,
  origin: string,
) {
  // The entrypoint already authorized this reviewer and read this revision.
  const batch = await withOwnerTransaction(ownerId, async (tx) => {
    const [row] = await tx
      .select()
      .from(batches)
      .where(and(eq(batches.id, draft.batchId), eq(batches.ownerId, ownerId)));
    return row;
  });
  if (!batch || batch.status !== 'complete')
    throw new IndividualSequenceError(
      409,
      'Claude must finish the entire batch before you can approve.',
    );
  // Both preflights are read-only and independent. Keep network I/O outside
  // the enrollment transaction; neither result alone authorizes enrollment.
  const [[lead], sender] = await Promise.all([
    approvalPreflight('salesforce', () =>
      selectedSalesforceLeads([draft.leadId], batch.organizationId, {
        optional: ['City', 'State', 'Country'],
      }),
    ),
    approvalPreflight('mailbox', () =>
      prepareSequenceEnrollment(ownerId, origin),
    ),
  ]);
  if (lead.email !== draft.email)
    throw new IndividualSequenceError(
      409,
      'The Lead email changed in Salesforce. Submit a new draft for the updated recipient.',
    );
  const zone = individualLeadTimeZone({
    city: lead.salesforceFields?.city,
    state: lead.salesforceFields?.state,
    country: lead.salesforceFields?.country,
  });
  if (zone.timeZone !== draft.timeZone)
    throw new IndividualSequenceError(
      409,
      'The Lead location changed in Salesforce. Submit a new draft to review its updated timezone.',
    );
  if (sender.mailboxEmail.toLowerCase() === lead.email.toLowerCase())
    throw new IndividualSequenceError(
      400,
      'You cannot enroll your sending mailbox.',
    );
  return { lead, sender };
}

export async function approveIndividualDraft(
  ownerId: string,
  id: string,
  value: unknown,
  origin: string,
) {
  await requireIndividualReviewer(ownerId);
  const input = individualApproveInput.parse(value);
  const current = await withOwnerTransaction(ownerId, (tx) =>
    readIndividualDraft(tx, ownerId, id),
  );
  // Retried approvals never create another enrollment or send.
  if (current.status === 'approved')
    return { draft: current, alreadyApproved: true };
  assertIndividualRevision(current, input.revision);
  // Reject already-invalid schedules before slow external preflights. The
  // locked check below is still authoritative if time or the revision changes.
  reviewedSchedules(current.steps, current.timeZone);
  const { lead, sender } = await approvalContext(ownerId, current, origin);
  return withOwnerTransaction(ownerId, async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`${ownerId}:individual-email:${lead.email}`}, 0))`,
    );
    const draft = await readIndividualDraft(tx, ownerId, id, true);
    if (draft.status === 'approved') return { draft, alreadyApproved: true };
    assertIndividualRevision(draft, input.revision);
    const times = reviewedSchedules(draft.steps, draft.timeZone);
    const [existing] = await tx
      .select({ id: glyphSequenceEnrollments.id })
      .from(glyphSequenceEnrollments)
      .where(
        and(
          eq(glyphSequenceEnrollments.ownerId, ownerId),
          eq(glyphSequenceEnrollments.contactEmail, lead.email),
          inArray(glyphSequenceEnrollments.status, [
            'active',
            'processing',
            'paused',
            'needs_attention',
          ]),
        ),
      )
      .limit(1);
    if (existing)
      throw new IndividualSequenceError(
        409,
        'This recipient already has an unfinished sequence. Review that enrollment first.',
      );
    await tx
      .insert(glyphContacts)
      .values({
        id: randomUUID(),
        ownerId,
        email: lead.email,
        firstName: lead.firstName,
        lastName: lead.lastName,
        emailSuffix: lead.email.split('@')[1],
      })
      .onConflictDoNothing();
    const sequenceId = randomUUID();
    const enrollmentId = randomUUID();
    // Shared sequence readers must never receive recipient-specific copy.
    // The actual reviewed copy lives only in owner-private drafts/enrollments.
    await tx.insert(glyphSequences).values({
      id: sequenceId,
      ownerId,
      name: 'Individual lead sequence',
      status: 'active',
      steps: draft.steps.map(() => ({
        subject: 'Individual lead sequence',
        body: 'Recipient-specific copy is available only in the owner review queue.',
        delayHours: 24,
      })),
    });
    await tx.insert(glyphSequenceEnrollments).values({
      id: enrollmentId,
      ownerId,
      sequenceId,
      contactEmail: lead.email,
      contactName: [lead.firstName, lead.lastName].filter(Boolean).join(' '),
      mailboxEmail: sender.mailboxEmail,
      origin: sender.publicOrigin,
      steps: draft.steps.map((step, index) => ({
        subject: step.subject,
        body: step.body,
        delayHours: 24,
        scheduledAt: times[index],
      })),
      nextAt: new Date(times[0]),
    });
    const [approved] = await tx
      .update(drafts)
      .set({
        status: 'approved',
        approvedBy: ownerId,
        approvedAt: new Date(),
        sequenceId,
        enrollmentId,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(drafts.id, id),
          eq(drafts.ownerId, ownerId),
          eq(drafts.revision, input.revision),
        ),
      )
      .returning();
    return {
      draft: { ...approved, batchName: draft.batchName },
      alreadyApproved: false,
    };
  });
}
