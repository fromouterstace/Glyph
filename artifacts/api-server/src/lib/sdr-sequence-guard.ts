import { and, eq } from 'drizzle-orm';
import { glyphSdrDrafts as drafts, glyphSequences } from '@workspace/db';
import type { OwnerTransaction } from './owner-database';
import { SequenceError } from './sequences';
import { outreachStepsHash } from './sdr-outreach-policy';
import { assertSdrRecipientsAllowed } from './sdr-suppression';

type Copy = {
  subject: string;
  body: string;
  bodyHtml?: string | null;
  delayHours: number;
  variantB?: unknown;
};
export async function sdrEnrollmentGuard(
  tx: OwnerTransaction,
  ownerId: string,
  sequenceId: string,
  steps: Copy[],
  contacts: { id: string; email: string }[],
) {
  const [draft] = await tx
    .select()
    .from(drafts)
    .where(and(eq(drafts.ownerId, ownerId), eq(drafts.sequenceId, sequenceId)))
    .for('update');
  if (!draft) return null; // Existing manually authored sequences are unchanged.
  await assertSdrRecipientsAllowed(
    tx,
    contacts.map((contact) => contact.email),
  );
  if (
    !['approved', 'enrolled'].includes(draft.status) ||
    !draft.approvalHash ||
    !draft.approvedAt ||
    steps.some((s) => !!s.variantB) ||
    outreachStepsHash(steps) !== outreachStepsHash(draft.steps) ||
    JSON.stringify(contacts.map((c) => c.id).sort()) !==
      JSON.stringify([...draft.recipientIds].sort()) ||
    contacts.some(
      (c) =>
        !draft.approvedRecipients.some(
          (r) => r.contactId === c.id && r.email === c.email,
        ),
    )
  )
    throw new SequenceError(
      409,
      'This SDR sequence requires approval of its exact copy, recipients and schedule.',
    );
  return draft;
}

export function assertSdrResolvedCopies(
  draft: Awaited<ReturnType<typeof sdrEnrollmentGuard>>,
  values: { contactEmail: string; steps: Copy[] }[],
) {
  if (!draft) return;
  for (const value of values) {
    const approved = draft.approvedRecipients.find(
      (r) => r.email === value.contactEmail,
    );
    if (!approved || approved.stepsHash !== outreachStepsHash(value.steps))
      throw new SequenceError(
        409,
        'Resolved recipient copy changed. Return to SDR and approve a new preview.',
      );
  }
}

export async function markSdrEnrolled(
  tx: OwnerTransaction,
  draft: Awaited<ReturnType<typeof sdrEnrollmentGuard>>,
  inserted: number,
) {
  if (draft && inserted)
    await tx
      .update(drafts)
      .set({ status: 'enrolled', updatedAt: new Date() })
      .where(eq(drafts.id, draft.id));
}

export type SdrEnrollmentIntent = { id: string; revision: number };
export async function prepareSdrEnrollment(
  tx: OwnerTransaction,
  ownerId: string,
  sequence: { id: string; status: string; steps: Copy[] },
  contacts: { id: string; email: string }[],
  intent?: SdrEnrollmentIntent,
) {
  const draft = await sdrEnrollmentGuard(
    tx,
    ownerId,
    sequence.id,
    sequence.steps,
    contacts,
  );
  if (draft && !intent)
    throw new SequenceError(
      409,
      'Enroll approved SDR drafts from Anthropic SDR after reviewing the current revision.',
    );
  if (!intent) return draft;
  if (
    !draft ||
    draft.id !== intent.id ||
    draft.revision !== intent.revision ||
    sequence.status === 'archived'
  )
    throw new SequenceError(
      409,
      'The approved SDR revision changed or its sequence is archived. Preview and review it again.',
    );
  if (draft.status !== 'enrolled')
    await tx
      .update(glyphSequences)
      .set({ status: 'active' })
      .where(
        and(
          eq(glyphSequences.ownerId, ownerId),
          eq(glyphSequences.id, sequence.id),
        ),
      );
  return draft;
}

export async function assertSdrDispatchApproved(
  tx: OwnerTransaction,
  ownerId: string,
  sequenceId: string,
  email: string,
  steps: Copy[],
) {
  const [draft] = await tx
    .select()
    .from(drafts)
    .where(and(eq(drafts.ownerId, ownerId), eq(drafts.sequenceId, sequenceId)))
    .for('update');
  if (!draft) return;
  await assertSdrRecipientsAllowed(tx, [email]);
  if (draft.status !== 'enrolled' || !draft.approvalHash || !draft.approvedAt)
    throw new SequenceError(409, 'SDR approval is missing. No email was sent.');
  assertSdrResolvedCopies(draft, [{ contactEmail: email, steps }]);
}

export async function assertSdrSequenceEditAllowed(
  tx: OwnerTransaction,
  ownerId: string,
  sequenceId: string,
) {
  const [draft] = await tx
    .select({ id: drafts.id })
    .from(drafts)
    .where(and(eq(drafts.ownerId, ownerId), eq(drafts.sequenceId, sequenceId)))
    .for('update');
  if (draft)
    throw new SequenceError(
      409,
      'Edit SDR copy and timing in Anthropic SDR, then preview and approve its new revision.',
    );
}
