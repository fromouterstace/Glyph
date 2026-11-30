import { and, desc, eq } from 'drizzle-orm';
import {
  glyphSdrDrafts as drafts,
  glyphSequences,
  type SdrEmailStep,
} from '@workspace/db';
import { GetSdrDraftResponse, UpdateSdrDraftBody } from '@workspace/api-zod';
import { withOwnerTransaction, type OwnerTransaction } from './owner-database';
import { businessDomain } from './company-policy';
import { validateSequenceCopy, ownSequence } from './sequences';
import { SdrOutreachError } from './sdr-outreach-policy';

export const publicSdrDraft = (row: typeof drafts.$inferSelect) =>
  GetSdrDraftResponse.parse({
    ...row,
    approvedAt: row.approvedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });

export function validateSdrCopy(steps: SdrEmailStep[]) {
  validateSequenceCopy('SDR outreach', steps);
  if (new Set(steps.map((s) => s.subject)).size !== 1)
    throw new SdrOutreachError(
      400,
      'All three emails must share the first subject to stay in one recipient thread.',
    );
}

export async function ownSdrDraft(
  tx: OwnerTransaction,
  ownerId: string,
  id: string,
) {
  const [row] = await tx
    .select()
    .from(drafts)
    .where(and(eq(drafts.id, id), eq(drafts.ownerId, ownerId)))
    .for('update');
  if (!row) throw new SdrOutreachError(404, 'Draft not found.');
  return row;
}

export async function lockDraftForReview(
  tx: OwnerTransaction,
  ownerId: string,
  id: string,
) {
  const [peek] = await tx
    .select({ sequenceId: drafts.sequenceId })
    .from(drafts)
    .where(and(eq(drafts.ownerId, ownerId), eq(drafts.id, id)));
  // All operations touching both rows follow enrollment's sequence→draft order.
  if (peek?.sequenceId) {
    const sequence = await ownSequence(tx, ownerId, peek.sequenceId);
    if (sequence.status === 'archived')
      throw new SdrOutreachError(
        409,
        'This draft’s sequence is archived. Start a new research draft instead.',
      );
  }
  const row = await ownSdrDraft(tx, ownerId, id);
  if (row.sequenceId !== peek?.sequenceId)
    throw new SdrOutreachError(
      409,
      'Approval changed concurrently. Reload the draft.',
    );
  return row;
}

export async function pauseBoundDraftSequence(
  tx: OwnerTransaction,
  row: typeof drafts.$inferSelect,
) {
  if (row.sequenceId)
    await tx
      .update(glyphSequences)
      .set({ status: 'paused' })
      .where(
        and(
          eq(glyphSequences.ownerId, row.ownerId),
          eq(glyphSequences.id, row.sequenceId),
        ),
      );
}

export function assertDraftRevision(
  row: { revision: number },
  revision: number,
) {
  if (row.revision !== revision)
    throw new SdrOutreachError(
      409,
      'The draft changed. Reload and review the current revision.',
    );
}

export function readSdrDraft(ownerId: string, id: string) {
  return withOwnerTransaction(ownerId, async (tx) =>
    publicSdrDraft(await ownSdrDraft(tx, ownerId, id)),
  );
}
export function listSdrDrafts(ownerId: string, domain?: string) {
  if (domain && businessDomain(domain) !== domain)
    throw new SdrOutreachError(400, 'A valid company domain is required.');
  return withOwnerTransaction(ownerId, async (tx) => {
    const rows = await tx
      .select()
      .from(drafts)
      .where(
        and(
          eq(drafts.ownerId, ownerId),
          domain ? eq(drafts.domain, domain) : undefined,
        ),
      )
      .orderBy(desc(drafts.createdAt), desc(drafts.id))
      .limit(50);
    return rows.map(publicSdrDraft);
  });
}

export async function updateSdrDraft(
  ownerId: string,
  id: string,
  body: unknown,
) {
  const input = UpdateSdrDraftBody.strict().safeParse(body);
  if (!input.success)
    throw new SdrOutreachError(
      400,
      'Save exactly three emails, recipients and the current revision.',
    );
  validateSdrCopy(input.data.steps);
  return withOwnerTransaction(ownerId, async (tx) => {
    const row = await lockDraftForReview(tx, ownerId, id);
    assertDraftRevision(row, input.data.revision);
    if (!['draft', 'approved'].includes(row.status))
      throw new SdrOutreachError(
        409,
        'Only an unenrolled, generated draft can be edited.',
      );
    const [updated] = await tx
      .update(drafts)
      .set({
        steps: input.data.steps,
        recipientIds: [...new Set(input.data.recipientIds)],
        revision: row.revision + 1,
        status: 'draft',
        approvalHash: null,
        approvedAt: null,
        approvedRecipients: [],
        updatedAt: new Date(),
      })
      .where(eq(drafts.id, row.id))
      .returning();
    await pauseBoundDraftSequence(tx, row);
    return publicSdrDraft(updated);
  });
}
