import { and, eq, inArray } from 'drizzle-orm';
import { glyphContacts, glyphSdrDrafts as drafts } from '@workspace/db';
import {
  PreviewSdrDraftBody,
  PreviewSdrDraftResponse,
} from '@workspace/api-zod';
import { withOwnerTransaction, type OwnerTransaction } from './owner-database';
import { assertSdrRecipientsAllowed } from './sdr-suppression';
import {
  renderSequenceSteps,
  PersonalizationError,
} from './sequence-personalization';
import {
  assertDraftRevision,
  ownSdrDraft,
  validateSdrCopy,
} from './sdr-draft-store';
import {
  outreachEmails,
  outreachPreviewHash,
  outreachStepsHash,
  SdrOutreachError,
} from './sdr-outreach-policy';

export async function resolvedSdrRecipients(
  tx: OwnerTransaction,
  ownerId: string,
  draft: typeof drafts.$inferSelect,
) {
  const steps = outreachEmails.parse(draft.steps);
  validateSdrCopy(steps);
  const ids = [...new Set(draft.recipientIds)].sort();
  if (!ids.length || ids.length > 200)
    throw new SdrOutreachError(
      400,
      'Select between one and 200 actual recipients.',
    );
  const contacts = await tx
    .select()
    .from(glyphContacts)
    .where(
      and(eq(glyphContacts.ownerId, ownerId), inArray(glyphContacts.id, ids)),
    );
  if (contacts.length !== ids.length)
    throw new SdrOutreachError(
      404,
      'One or more recipients are not in your account.',
    );
  await assertSdrRecipientsAllowed(
    tx,
    contacts.map((contact) => contact.email),
  );
  try {
    return contacts
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((contact) => {
        const name = [contact.firstName, contact.lastName]
          .filter(Boolean)
          .join(' ');
        const resolved = renderSequenceSteps(steps, {
          firstName: contact.firstName,
          lastName: contact.lastName,
          fullName: name,
          company: '',
          email: contact.email,
        });
        return {
          contactId: contact.id,
          email: contact.email,
          name,
          steps: resolved,
          stepsHash: outreachStepsHash(resolved),
        };
      });
  } catch (error) {
    if (error instanceof PersonalizationError)
      throw new SdrOutreachError(409, error.message);
    throw error;
  }
}

export function sdrApprovalToken(
  draft: typeof drafts.$inferSelect,
  recipients: { contactId: string; email: string; stepsHash: string }[],
) {
  return outreachPreviewHash({
    id: draft.id,
    ownerId: draft.ownerId,
    revision: draft.revision,
    copy: outreachStepsHash(draft.steps),
    recipients: recipients.map(({ contactId, email, stepsHash }) => ({
      contactId,
      email,
      stepsHash,
    })),
  });
}

export async function previewSdrDraft(
  ownerId: string,
  id: string,
  body: unknown,
) {
  const input = PreviewSdrDraftBody.strict().safeParse(body);
  if (!input.success)
    throw new SdrOutreachError(
      400,
      'Supply the current revision and an optional selected recipient.',
    );
  return withOwnerTransaction(ownerId, async (tx) => {
    const draft = await ownSdrDraft(tx, ownerId, id);
    assertDraftRevision(draft, input.data.revision);
    if (!['draft', 'approved'].includes(draft.status))
      throw new SdrOutreachError(
        409,
        'Only an unenrolled generated draft can be previewed.',
      );
    const recipients = await resolvedSdrRecipients(tx, ownerId, draft);
    const selected = input.data.contactId
      ? recipients.find((r) => r.contactId === input.data.contactId)
      : recipients[0];
    if (!selected)
      throw new SdrOutreachError(
        400,
        'Choose a selected recipient to preview.',
      );
    return PreviewSdrDraftResponse.parse({
      revision: draft.revision,
      previewToken: sdrApprovalToken(draft, recipients),
      recipients: recipients.map(({ contactId, name, email }) => ({
        contactId,
        name,
        email,
      })),
      contactId: selected.contactId,
      steps: selected.steps,
      notice:
        'These are resolved email drafts. Follow-ups retain the first email subject in a separate thread per recipient. First delay is from enrollment; later delays are from the prior confirmed send. Minimum first delay is one minute. Send times are targets, not guarantees. Emails include Glyph engagement tracking and its disclosure; pixel loads are not proof of reading. Approval does not enroll or send.',
    });
  });
}
