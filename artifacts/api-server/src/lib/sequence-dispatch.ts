import { randomUUID } from 'node:crypto';
import { renderSequenceSteps } from './sequence-personalization';
import { and, eq, inArray } from 'drizzle-orm';
import {
  glyphMessages,
  glyphSequenceAttempts,
  glyphSequenceEnrollments,
  glyphSettings,
  glyphEvents,
  glyphMessageThreads,
  type GlyphMessage,
  type SequenceEnrollment,
  type SequenceSnapshotStep,
} from '@workspace/db';
import { messageIds } from './reply-matching';
import { withOwnerTransaction } from './owner-database';
import { userMailboxEmail, newToken } from './gmail';
import { sequenceReplies } from './sequence-replies';
import { prepareWebSend } from './prepare-web-send';
import { claimDraftForSend } from './message-lifecycle';
import { submitClaimedWebSend } from './web-send-submission';
import { resolveTrackingOrigin } from './tracking-origin';
import { ownSequence } from './sequences';
import { verifyIndividualSendEligibility } from './individual-sequence-send-guard';
import { sequenceStepDelay } from './sequence-step-timing';

export type SequenceDispatchPhase =
  | 'dispatch start'
  | 'Salesforce eligibility'
  | 'Gmail sender verification'
  | 'sequence history'
  | 'recorded reply check'
  | 'Gmail reply search'
  | 'tracking origin'
  | 'create sequence message'
  | 'prepare Gmail message'
  | 'final reply check'
  | 'claim sequence draft'
  | 'Gmail submission'
  | 'schedule next step';

type ReportPhase = (phase: SequenceDispatchPhase) => void;

async function enrollmentMessages(enrollment: SequenceEnrollment) {
  return withOwnerTransaction(enrollment.ownerId, (tx) =>
    tx
      .select({ message: glyphMessages, step: glyphSequenceAttempts.step })
      .from(glyphSequenceAttempts)
      .innerJoin(
        glyphMessages,
        eq(glyphMessages.id, glyphSequenceAttempts.messageId),
      )
      .where(
        and(
          eq(glyphSequenceAttempts.ownerId, enrollment.ownerId),
          eq(glyphSequenceAttempts.enrollmentId, enrollment.id),
        ),
      )
      .orderBy(glyphSequenceAttempts.step),
  );
}
export async function finishEnrollment(
  enrollment: SequenceEnrollment,
  status: string,
  lastError: string | null = null,
  nextStep = enrollment.nextStep,
  delayMs = 0,
) {
  return withOwnerTransaction(enrollment.ownerId, async (tx) => {
    const parent = await ownSequence(
      tx,
      enrollment.ownerId,
      enrollment.sequenceId,
    );
    const cancelled =
      parent.status === 'archived' && ['active', 'paused'].includes(status);
    return tx
      .update(glyphSequenceEnrollments)
      .set({
        status: cancelled ? 'cancelled' : status,
        lastError,
        nextStep,
        claimedAt: null,
        nextAt: new Date(Date.now() + delayMs),
      })
      .where(
        and(
          eq(glyphSequenceEnrollments.id, enrollment.id),
          eq(glyphSequenceEnrollments.ownerId, enrollment.ownerId),
          eq(glyphSequenceEnrollments.status, 'processing'),
          eq(glyphSequenceEnrollments.claimedAt, enrollment.claimedAt!),
        ),
      );
  });
}
async function createStepMessage(
  enrollment: SequenceEnrollment,
  originals: GlyphMessage[],
) {
  const { ownerId, sequenceId, nextStep } = enrollment;
  return withOwnerTransaction(ownerId, async (tx) => {
    const sequence = await ownSequence(tx, ownerId, sequenceId);
    if (sequence.status !== 'active') return undefined;
    const [current] = await tx
      .select()
      .from(glyphSequenceEnrollments)
      .where(
        and(
          eq(glyphSequenceEnrollments.id, enrollment.id),
          eq(glyphSequenceEnrollments.ownerId, ownerId),
          eq(glyphSequenceEnrollments.status, 'processing'),
          eq(glyphSequenceEnrollments.claimedAt, enrollment.claimedAt!),
        ),
      )
      .for('update');
    if (!current) return undefined;
    // Optional HTML extends the existing JSON step format; legacy rows omit it.
    const savedStep: import('@workspace/api-zod').SequenceStep | undefined =
      current.steps[nextStep];
    if (!savedStep) throw new Error('Missing sequence step');
    const root = originals[0];
    const step = {
      ...savedStep,
      subject: root?.subject ?? savedStep.subject,
    };
    // Old enrollments predate merge-field rendering. Never send literal tokens
    // or guess at missing Salesforce data for an existing recipient snapshot.
    renderSequenceSteps(
      [step],
      {
        firstName: '',
        lastName: '',
        fullName: '',
        company: '',
        email: '',
      },
      { requireResolved: true },
    );
    const id = randomUUID();
    const [message] = await tx
      .insert(glyphMessages)
      .values({
        id,
        ownerId,
        recipientEmail: current.contactEmail,
        recipientName: current.contactName,
        toEmails: [current.contactEmail],
        ccEmails: [],
        bccEmails: [],
        subject: step.subject,
        body: step.body,
        bodyHtml: step.bodyHtml ?? null,
        pixelToken: newToken(),
        rfcMessageId: `${id}@glyph.mail`,
        trackOpens: true,
        trackClicks: true,
        deliverySource: 'web',
      })
      .returning();
    if (root) {
      const references = messageIds(root.rfcMessageId);
      if (references.length !== 1)
        throw new Error('The first sequence email has no safe reply reference');
      const [thread] = await tx
        .select()
        .from(glyphMessageThreads)
        .where(eq(glyphMessageThreads.messageId, root.id));
      // Reply to this enrollment's first email, including for pre-upgrade
      // enrollments whose intervening messages were sent as separate threads.
      // prepareWebSend verifies the root's Gmail metadata before any submission.
      await tx.insert(glyphMessageThreads).values({
        messageId: id,
        conversationId: thread?.conversationId ?? root.id,
        referenceIds: references,
        senderEmail: current.mailboxEmail,
      });
    }
    await tx.insert(glyphSequenceAttempts).values({
      id: randomUUID(),
      ownerId,
      enrollmentId: enrollment.id,
      step: nextStep,
      messageId: id,
    });
    return message;
  });
}
async function ownedTrackingOrigin(enrollment: SequenceEnrollment) {
  const [settings] = await withOwnerTransaction(enrollment.ownerId, (tx) =>
    tx
      .select()
      .from(glyphSettings)
      .where(eq(glyphSettings.ownerId, enrollment.ownerId)),
  );
  return resolveTrackingOrigin(
    enrollment.origin,
    settings?.trackingBaseUrl ?? '',
    'web',
  );
}

/** Claimed jobs never automatically retry an existing step attempt. */
export async function dispatchSequenceEnrollment(
  enrollment: SequenceEnrollment,
  reportPhase: ReportPhase = () => {},
) {
  reportPhase('Salesforce eligibility');
  await verifyIndividualSendEligibility(enrollment);
  reportPhase('Gmail sender verification');
  const from = await userMailboxEmail(enrollment.ownerId);
  if (from.toLowerCase() !== enrollment.mailboxEmail.toLowerCase()) {
    await finishEnrollment(
      enrollment,
      'paused',
      'The connected sender changed. Reconnect the original mailbox before resuming.',
    );
    return;
  }
  reportPhase('sequence history');
  const previous = await enrollmentMessages(enrollment);
  if (!(await confirmSequenceHistory(enrollment, previous))) return;
  const originals = previous.map(({ message }) => message);
  if (!(await confirmNoSequenceReply(enrollment, originals, reportPhase)))
    return;
  await sendSequenceStep(enrollment, originals, from, reportPhase);
}

async function confirmSequenceHistory(
  enrollment: SequenceEnrollment,
  previous: Awaited<ReturnType<typeof enrollmentMessages>>,
) {
  if (
    previous.length !== enrollment.nextStep ||
    previous.some(({ step }, index) => step !== index)
  ) {
    await finishEnrollment(
      enrollment,
      'needs_attention',
      'Sequence history is incomplete. No follow-up was sent; review prior steps before continuing.',
    );
    return false;
  }
  if (previous.some(({ message }) => message.status !== 'sent')) {
    await finishEnrollment(
      enrollment,
      'needs_attention',
      'A prior send is not confirmed. Review Gmail Sent; automatic retries are disabled.',
    );
    return false;
  }
  return true;
}

async function confirmNoSequenceReply(
  enrollment: SequenceEnrollment,
  originals: GlyphMessage[],
  reportPhase: ReportPhase,
) {
  reportPhase('recorded reply check');
  if (await hasRecordedReply(enrollment, originals)) {
    await finishEnrollment(enrollment, 'replied');
    return false;
  }
  reportPhase('Gmail reply search');
  const replies = await sequenceReplies(enrollment, originals);
  if (replies.replied) {
    await finishEnrollment(enrollment, 'replied');
    return false;
  }
  if (!replies.complete) {
    await finishEnrollment(
      enrollment,
      'active',
      'Reply check incomplete; no email sent. Retrying the read in five minutes.',
      enrollment.nextStep,
      300_000,
    );
    return false;
  }
  return true;
}

async function sendSequenceStep(
  enrollment: SequenceEnrollment,
  originals: GlyphMessage[],
  from: string,
  reportPhase: ReportPhase,
) {
  reportPhase('tracking origin');
  const base = await ownedTrackingOrigin(enrollment);
  reportPhase('create sequence message');
  const message = await createStepMessage(enrollment, originals);
  if (!message) {
    await finishEnrollment(
      enrollment,
      'paused',
      'Sequence paused before submission.',
    );
    return;
  }
  reportPhase('prepare Gmail message');
  const prepared = await prepareWebSend(message, from, base);
  // A reply recorded while MIME was prepared also blocks this new send.
  reportPhase('final reply check');
  if (await hasRecordedReply(enrollment, originals)) {
    await finishEnrollment(enrollment, 'replied');
    return;
  }
  reportPhase('claim sequence draft');
  if (!(await claimDraftForSend(message, prepared.links)))
    throw new Error('Sequence draft changed before submission');
  reportPhase('Gmail submission');
  const submitted = await submitClaimedWebSend(message, prepared.payload);
  if (!submitted.ok) {
    await finishEnrollment(enrollment, 'needs_attention', submitted.error);
    return;
  }
  reportPhase('schedule next step');
  const next = enrollment.nextStep + 1;
  const delay = sequenceStepDelay(
    enrollment.steps[next] as SequenceSnapshotStep | undefined,
  );
  if (!Number.isFinite(delay)) {
    await finishEnrollment(
      enrollment,
      'needs_attention',
      'The approved next-step schedule is invalid. No further email will send automatically.',
      next,
    );
    return;
  }
  await finishEnrollment(
    enrollment,
    next >= enrollment.steps.length ? 'completed' : 'active',
    null,
    next,
    delay,
  );
}
async function hasRecordedReply(
  enrollment: SequenceEnrollment,
  messages: GlyphMessage[],
) {
  if (!messages.length) return false;
  return withOwnerTransaction(enrollment.ownerId, async (tx) => {
    const found = await tx
      .select({ id: glyphEvents.id })
      .from(glyphEvents)
      .where(
        and(
          eq(glyphEvents.type, 'reply'),
          eq(glyphEvents.automated, false),
          inArray(
            glyphEvents.messageId,
            messages.map((m) => m.id),
          ),
        ),
      )
      .limit(1);
    return found.length > 0;
  });
}
