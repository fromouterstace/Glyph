import { randomInt, randomUUID } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import {
  glyphContacts,
  glyphSequenceEnrollments,
  type SequenceSnapshotStep as StoredSequenceStep,
} from '@workspace/db';
import type { SequenceStep as ApiSequenceStep } from '@workspace/api-zod';
import { userMailboxEmail } from './gmail';
import { withOwnerTransaction } from './owner-database';
import { ownSequence, SequenceError, sequenceDetail } from './sequences';
import { resolveTrackingOrigin } from './tracking-origin';
import {
  PersonalizationError,
  renderSequenceSteps,
  type SequenceFields,
} from './sequence-personalization';
import {
  prepareSdrEnrollment,
  assertSdrResolvedCopies,
  markSdrEnrolled,
  type SdrEnrollmentIntent,
} from './sdr-sequence-guard';

export function assignExperimentVariant(
  steps: ApiSequenceStep[],
  pick: () => 'A' | 'B' = () => (randomInt(2) === 0 ? 'A' : 'B'),
): StoredSequenceStep[] {
  if (!steps.some((step) => step.variantB)) return steps;
  const experimentId = steps.find((step) => step.variantB)?.experimentId;
  if (!experimentId)
    throw new SequenceError(
      409,
      'Save this sequence again to initialize its A/B test.',
    );
  const variant = pick();
  return steps.map((step) => {
    const { variantB, ...variantA } = step;
    return {
      ...(variant === 'B' && variantB ? variantB : variantA),
      delayHours: step.delayHours,
      experimentId,
      experimentVariant: variant,
    };
  });
}

export async function enrollSequenceContacts(
  ownerId: string,
  sequenceId: string,
  ids: string[],
  origin: string,
) {
  const prepared = await prepareSequenceEnrollment(ownerId, origin);
  return enrollPreparedSequenceContacts(ownerId, sequenceId, ids, prepared);
}

// Resolve provider identity before opening any database transaction.
export async function prepareSequenceEnrollment(
  ownerId: string,
  origin: string,
) {
  // Bind scheduled mail to the environment which owns these records.
  let publicOrigin: string;
  try {
    publicOrigin = resolveTrackingOrigin(origin, '', 'web');
  } catch {
    throw new SequenceError(
      409,
      'Automatic enrollment sends real email and is unavailable in Preview. Use published Glyph; contacts and sequences do not transfer between environments.',
    );
  }
  let mailboxEmail: string;
  try {
    mailboxEmail = await userMailboxEmail(ownerId);
  } catch {
    throw new SequenceError(
      409,
      'Connect or reconnect your own Gmail account before starting automatic email sequences.',
    );
  }
  return { ownerId, mailboxEmail, publicOrigin };
}

export async function enrollPreparedSequenceContacts(
  ownerId: string,
  sequenceId: string,
  ids: string[],
  prepared: Awaited<ReturnType<typeof prepareSequenceEnrollment>>,
  recipientFields: ReadonlyMap<string, SequenceFields> = new Map(),
  sdrIntent?: SdrEnrollmentIntent,
) {
  if (prepared.ownerId !== ownerId)
    throw new SequenceError(
      400,
      'The sending mailbox must belong to this account.',
    );
  const { mailboxEmail, publicOrigin } = prepared;
  return withOwnerTransaction(ownerId, async (tx) => {
    const sequence = await ownSequence(tx, ownerId, sequenceId);
    if (sequence.status !== 'active' && !sdrIntent)
      throw new SequenceError(
        409,
        'Activate this sequence before enrolling contacts.',
      );
    const contactIds = [...new Set(ids)];
    const contacts = await tx
      .select()
      .from(glyphContacts)
      .where(
        and(
          eq(glyphContacts.ownerId, ownerId),
          inArray(glyphContacts.id, contactIds),
        ),
      );
    if (contacts.length !== contactIds.length)
      throw new SequenceError(
        404,
        'One or more contacts were not found in your account.',
      );
    const sdrDraft = await prepareSdrEnrollment(
      tx,
      ownerId,
      sequence,
      contacts,
      sdrIntent,
    );
    if (sdrDraft?.status === 'enrolled')
      return { enrolled: 0, skipped: contacts.length };
    if (
      contacts.some((c) => c.email.toLowerCase() === mailboxEmail.toLowerCase())
    )
      throw new SequenceError(
        400,
        'You cannot enroll your sending mailbox in its own sequence.',
      );
    if (contacts.some((c) => /["\\]/.test(c.email)))
      throw new SequenceError(
        400,
        'A contact email cannot contain quotes or backslashes for sequence reply searches.',
      );
    const existing = await tx
      .select({
        contactEmail: glyphSequenceEnrollments.contactEmail,
        steps: glyphSequenceEnrollments.steps,
      })
      .from(glyphSequenceEnrollments)
      .where(
        and(
          eq(glyphSequenceEnrollments.ownerId, ownerId),
          eq(glyphSequenceEnrollments.sequenceId, sequenceId),
        ),
      );
    const seenEmails = new Set(
      existing.map((e) => e.contactEmail.toLowerCase()),
    );
    const eligible = contacts.filter((contact) => {
      const email = contact.email.toLowerCase();
      if (seenEmails.has(email)) return false;
      seenEmails.add(email);
      return true;
    });
    if (existing.length + eligible.length > 200)
      throw new SequenceError(
        409,
        'Each sequence supports at most 200 enrollments, including history.',
      );
    if (!eligible.length) return { enrolled: 0, skipped: contacts.length };
    const pick = balancedVariantPicker(sequence.steps, existing);
    let values;
    try {
      values = eligible.map((c) => {
        const fields = recipientFields.get(c.email) ?? {
          firstName: c.firstName,
          lastName: c.lastName,
          fullName: [c.firstName, c.lastName].filter(Boolean).join(' '),
          email: c.email,
          company: '',
        };
        return {
          id: randomUUID(),
          ownerId,
          sequenceId,
          contactEmail: c.email,
          contactName: [fields.firstName, fields.lastName]
            .filter(Boolean)
            .join(' '),
          mailboxEmail,
          origin: publicOrigin,
          steps: renderSequenceSteps(
            assignExperimentVariant(sequence.steps, pick),
            fields,
          ),
          status: 'active',
          nextAt: new Date(
            Date.now() +
              Math.max(60_000, sequence.steps[0].delayHours * 3_600_000),
          ),
        };
      });
    } catch (error) {
      if (error instanceof PersonalizationError)
        throw new SequenceError(409, error.message);
      throw error;
    }
    assertSdrResolvedCopies(sdrDraft, values);
    const inserted = await tx
      .insert(glyphSequenceEnrollments)
      .values(values)
      .onConflictDoNothing()
      .returning({ id: glyphSequenceEnrollments.id });
    await markSdrEnrolled(tx, sdrDraft, inserted.length);
    return {
      enrolled: inserted.length,
      skipped: contacts.length - inserted.length,
    };
  });
}

function balancedVariantPicker(
  steps: StoredSequenceStep[],
  existing: { steps: StoredSequenceStep[] }[],
) {
  const experimentId = steps.find((step) => step.variantB)?.experimentId;
  const assigned = { A: 0, B: 0 };
  for (const row of existing) {
    const step = row.steps.find(
      (s) => experimentId && s.experimentId === experimentId,
    );
    if (step?.experimentVariant === 'A' || step?.experimentVariant === 'B')
      assigned[step.experimentVariant]++;
  }
  return (): 'A' | 'B' => {
    const variant =
      assigned.A === assigned.B
        ? randomInt(2) === 0
          ? 'A'
          : 'B'
        : assigned.A < assigned.B
          ? 'A'
          : 'B';
    assigned[variant]++;
    return variant;
  };
}

export async function updateSequenceEnrollment(
  ownerId: string,
  id: string,
  status: 'active' | 'paused' | 'cancelled',
) {
  const sequenceId = await withOwnerTransaction(ownerId, async (tx) => {
    const [row] = await tx
      .select()
      .from(glyphSequenceEnrollments)
      .where(
        and(
          eq(glyphSequenceEnrollments.id, id),
          eq(glyphSequenceEnrollments.ownerId, ownerId),
        ),
      )
      .for('update');
    if (!row) throw new SequenceError(404, 'Enrollment not found.');
    if (
      !['active', 'paused'].includes(row.status) &&
      !(row.status === 'needs_attention' && status === 'cancelled')
    )
      throw new SequenceError(
        409,
        'This enrollment is processing, finished, or requires send-status review. It cannot be resumed automatically.',
      );
    await tx
      .update(glyphSequenceEnrollments)
      .set({ status })
      .where(
        and(
          eq(glyphSequenceEnrollments.id, id),
          eq(glyphSequenceEnrollments.ownerId, ownerId),
        ),
      );
    return row.sequenceId;
  });
  const detail = await sequenceDetail(ownerId, sequenceId);
  return detail.enrollments.find((e) => e.id === id)!;
}
