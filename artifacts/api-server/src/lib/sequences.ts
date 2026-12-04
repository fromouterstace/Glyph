import { randomUUID } from 'node:crypto';
import { and, count, desc, eq, inArray, sql } from 'drizzle-orm';
import {
  glyphSequences,
  glyphSequenceEnrollments,
  glyphSequenceAttempts,
  glyphMessages,
} from '@workspace/db';
import type { SequenceSnapshotStep as StoredSequenceStep } from '@workspace/db';
import type { SequenceStepInput } from '@workspace/api-zod';
import { withOwnerTransaction, type OwnerTransaction } from './owner-database';
import { sanitizeEmailHtml } from './email-html';
import { withSharedReadTransaction } from './shared-read-database';
import {
  PersonalizationError,
  validateSequencePlaceholders,
} from './sequence-personalization';

function sanitizedCopy<T extends { bodyHtml?: string | null }>(copy: T): T {
  if (copy.bodyHtml == null) return copy;
  const bodyHtml = sanitizeEmailHtml(copy.bodyHtml);
  if (bodyHtml.length > 50000)
    throw new SequenceError(400, 'The formatted step is too long.');
  return { ...copy, bodyHtml };
}

function sameExperimentCopy(
  previous: StoredSequenceStep,
  next: SequenceStepInput,
) {
  // PostgreSQL JSONB changes object-key order. Compare normalized copy, not
  // serialized request/database objects, or an unchanged save starts a new test.
  const signature = (step: SequenceStepInput) => {
    const copy = (
      value: SequenceStepInput | NonNullable<SequenceStepInput['variantB']>,
    ) => [value.subject, value.body, sanitizedCopy(value).bodyHtml ?? null];
    return JSON.stringify([
      step.delayHours,
      copy(step),
      step.variantB ? copy(step.variantB) : null,
    ]);
  };
  return signature(previous) === signature(next);
}

function sanitizedStep<T extends SequenceStepInput | StoredSequenceStep>(
  step: T,
): T {
  const primary = sanitizedCopy(step);
  if (!step.variantB) return primary;
  return {
    ...primary,
    variantB: sanitizedCopy(step.variantB),
  };
}

function formattedSteps(
  steps: SequenceStepInput[],
  previous: StoredSequenceStep[] = [],
): StoredSequenceStep[] {
  const testing = steps.some((step) => step.variantB);
  const normalized = steps.map((input, index) => {
    const step = sanitizedStep(input);
    const variantB = step.variantB ?? {
      subject: step.subject,
      body: step.body,
      bodyHtml: step.bodyHtml,
    };
    return {
      ...step,
      subject: index === 0 ? step.subject : steps[0].subject,
      ...(testing
        ? {
            variantB: {
              ...variantB,
              subject:
                index === 0
                  ? variantB.subject
                  : (steps[0].variantB?.subject ?? steps[0].subject),
            },
          }
        : {}),
    };
  });
  const previousId = previous[0]?.experimentId;
  const unchanged =
    previousId &&
    previous.length === normalized.length &&
    previous.every(
      (step, index) =>
        step.experimentId === previousId &&
        sameExperimentCopy(step, normalized[index]),
    );
  const experimentId = testing
    ? unchanged
      ? previousId
      : randomUUID()
    : undefined;
  return normalized.map((step) => ({
    ...step,
    ...(experimentId ? { experimentId } : {}),
  }));
}

function sequenceVariant(steps: StoredSequenceStep[]) {
  const first = steps[0];
  return first?.experimentId &&
    steps.every(
      (step) =>
        step.experimentId === first.experimentId &&
        step.experimentVariant === first.experimentVariant,
    )
    ? (first.experimentVariant ?? null)
    : null;
}

export class SequenceError extends Error {
  constructor(
    public status: 400 | 404 | 409,
    message: string,
    public reason:
      | 'validation'
      | 'preview'
      | 'mailbox'
      | 'inactive'
      | 'personalization'
      | 'capacity'
      | 'changed_copy'
      | 'duplicate_recipient'
      | 'salesforce_text'
      | 'individual_review_required' = 'validation',
  ) {
    super(message);
  }
}

export const MAX_SEQUENCES_PER_ACCOUNT = 500;

export function validateSequenceCopy(name: string, steps: SequenceStepInput[]) {
  try {
    validateSequencePlaceholders(steps);
  } catch (error) {
    if (error instanceof PersonalizationError)
      throw new SequenceError(400, error.message);
    throw error;
  }
  if (
    !name.trim() ||
    steps.some((s, i) => {
      const validCopy = (copy: {
        subject: string;
        body: string;
        bodyHtml?: string | null;
      }) =>
        !!copy.subject.trim() &&
        !!copy.body.trim() &&
        !/[\r\n]/.test(copy.subject) &&
        copy.subject.length <= 998 &&
        copy.body.length <= 20000 &&
        (copy.bodyHtml?.length ?? 0) <= 50000;
      return (
        !validCopy(s) ||
        (s.variantB != null && !validCopy(s.variantB)) ||
        (i > 0 && s.delayHours < 1)
      );
    })
  )
    throw new SequenceError(
      400,
      'Add a valid subject and body for every variant. Follow-ups must be at least one hour apart.',
    );
}
export const publicSequence = (
  row: typeof glyphSequences.$inferSelect,
  viewerId = row.ownerId,
) => ({
  id: row.id,
  name: row.name,
  steps: row.steps,
  status: row.status,
  createdAt: row.createdAt.toISOString(),
  canEdit: row.ownerId === viewerId,
});
export async function ownSequence(
  tx: OwnerTransaction,
  ownerId: string,
  id: string,
) {
  const [row] = await tx
    .select()
    .from(glyphSequences)
    .where(and(eq(glyphSequences.id, id), eq(glyphSequences.ownerId, ownerId)))
    .for('update');
  if (!row) throw new SequenceError(404, 'Sequence not found.');
  return row;
}
export async function listSequences(ownerId: string, shared = false) {
  const read = shared ? withSharedReadTransaction : withOwnerTransaction;
  return read(ownerId, async (tx) => ({
    sequences: (
      await tx
        .select()
        .from(glyphSequences)
        .where(shared ? undefined : eq(glyphSequences.ownerId, ownerId))
        .orderBy(desc(glyphSequences.createdAt))
    ).map((row) => publicSequence(row, ownerId)),
  }));
}
export async function createSequence(
  ownerId: string,
  input: { name: string; steps: SequenceStepInput[] },
) {
  validateSequenceCopy(input.name, input.steps);
  return withOwnerTransaction(ownerId, async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${ownerId + ':sequences'}, 0))`,
    );
    const [total] = await tx
      .select({ n: count() })
      .from(glyphSequences)
      .where(eq(glyphSequences.ownerId, ownerId));
    if (total.n >= MAX_SEQUENCES_PER_ACCOUNT)
      throw new SequenceError(
        409,
        `The account limit is ${MAX_SEQUENCES_PER_ACCOUNT} sequences.`,
      );
    const [row] = await tx
      .insert(glyphSequences)
      .values({
        id: randomUUID(),
        ownerId,
        name: input.name.trim(),
        steps: formattedSteps(input.steps),
        status: 'paused',
      })
      .returning();
    return publicSequence(row);
  });
}
export async function updateSequence(
  ownerId: string,
  id: string,
  input: { name?: string; steps?: SequenceStepInput[]; status?: string },
) {
  return withOwnerTransaction(ownerId, async (tx) => {
    const current = await ownSequence(tx, ownerId, id);
    if (current.status === 'archived')
      throw new SequenceError(409, 'Archived sequences are read-only.');
    validateSequenceCopy(
      input.name ?? current.name,
      input.steps ?? current.steps,
    );
    const [row] = await tx
      .update(glyphSequences)
      .set({
        ...input,
        ...(input.steps
          ? { steps: formattedSteps(input.steps, current.steps) }
          : {}),
      })
      .where(
        and(eq(glyphSequences.id, id), eq(glyphSequences.ownerId, ownerId)),
      )
      .returning();
    if (input.status === 'archived')
      await tx
        .update(glyphSequenceEnrollments)
        .set({ status: 'cancelled' })
        .where(
          and(
            eq(glyphSequenceEnrollments.ownerId, ownerId),
            eq(glyphSequenceEnrollments.sequenceId, id),
            inArray(glyphSequenceEnrollments.status, [
              'active',
              'paused',
              'needs_attention',
            ]),
          ),
        );
    return publicSequence(row);
  });
}
export async function sequenceDetail(
  ownerId: string,
  id: string,
  shared = false,
) {
  const read = shared ? withSharedReadTransaction : withOwnerTransaction;
  return read(ownerId, async (tx) => {
    const [sequence] = await tx
      .select()
      .from(glyphSequences)
      .where(
        and(
          eq(glyphSequences.id, id),
          shared ? undefined : eq(glyphSequences.ownerId, ownerId),
        ),
      );
    if (!sequence) throw new SequenceError(404, 'Sequence not found.');
    const canEdit = sequence.ownerId === ownerId;
    const enrollments = await tx
      .select()
      .from(glyphSequenceEnrollments)
      .where(
        and(
          eq(glyphSequenceEnrollments.ownerId, sequence.ownerId),
          eq(glyphSequenceEnrollments.sequenceId, id),
        ),
      )
      .orderBy(desc(glyphSequenceEnrollments.createdAt))
      .limit(200);
    const attempts =
      canEdit && enrollments.length
        ? await tx
            .select({
              enrollmentId: glyphSequenceAttempts.enrollmentId,
              step: glyphSequenceAttempts.step,
              messageId: glyphSequenceAttempts.messageId,
              status: glyphMessages.status,
            })
            .from(glyphSequenceAttempts)
            .innerJoin(
              glyphMessages,
              eq(glyphMessages.id, glyphSequenceAttempts.messageId),
            )
            .where(
              and(
                eq(glyphSequenceAttempts.ownerId, ownerId),
                inArray(
                  glyphSequenceAttempts.enrollmentId,
                  enrollments.map((e) => e.id),
                ),
              ),
            )
        : [];
    return {
      sequence: publicSequence(sequence, ownerId),
      enrollments: enrollments.map((e) => ({
        id: e.id,
        sequenceId: e.sequenceId,
        contactEmail: e.contactEmail,
        contactName: e.contactName,
        status: e.status,
        nextStep: e.nextStep,
        stepCount: e.steps.length,
        nextAt: e.nextAt.toISOString(),
        lastError: canEdit ? e.lastError : null,
        experimentVariant: canEdit ? sequenceVariant(e.steps) : null,
        attempts: attempts
          .filter((a) => a.enrollmentId === e.id)
          .sort((a, b) => a.step - b.step)
          .map(({ step, messageId, status }) => ({ step, messageId, status })),
      })),
    };
  });
}
