import {
  and,
  asc,
  count,
  eq,
  inArray,
  isNull,
  ne,
  notExists,
  sql,
} from 'drizzle-orm';
import { unionAll } from 'drizzle-orm/pg-core';
import {
  glyphIndividualBatches,
  glyphIndividualDrafts,
  glyphMessages,
  glyphSequenceAttempts,
  glyphSequenceEnrollments,
  glyphSequences,
} from '@workspace/db';
import { withOwnerTransaction, type OwnerTransaction } from './owner-database';
import { IndividualSequenceError } from './individual-sequence-policy';
import { requireIndividualReviewer } from './individual-sequence-access';

const EMAIL_STATUSES = ['draft', 'sending', 'uncertain', 'failed'] as const;
const SEQUENCE_STATUSES = [
  'active',
  'paused',
  'processing',
  'needs_attention',
] as const;

const effectiveSequenceStatus = sql<string>`case
  when ${glyphSequences.status} = 'paused'
    and ${glyphSequenceEnrollments.status} = 'active'
  then 'paused'
  else ${glyphSequenceEnrollments.status}
end`;

export async function getOwnerOutreachSummary(
  tx: OwnerTransaction,
  ownerId: string,
  now: Date,
) {
  const [activeSequenceCount] = await tx
    .select({ total: count() })
    .from(glyphSequences)
    .where(
      and(
        eq(glyphSequences.ownerId, ownerId),
        eq(glyphSequences.status, 'active'),
      ),
    );
  const [enrollmentCounts] = await tx
    .select({
      activeEnrollments: sql<number>`count(*) filter (where ${effectiveSequenceStatus} = 'active')::int`,
      dueEnrollments: sql<number>`count(*) filter (where ${effectiveSequenceStatus} = 'active' and ${glyphSequenceEnrollments.nextAt} <= ${now})::int`,
      processingEnrollments: sql<number>`count(*) filter (where ${glyphSequenceEnrollments.status} = 'processing')::int`,
      pausedEnrollments: sql<number>`count(*) filter (where ${effectiveSequenceStatus} = 'paused')::int`,
      needsAttentionEnrollments: sql<number>`count(*) filter (where ${glyphSequenceEnrollments.status} = 'needs_attention')::int`,
    })
    .from(glyphSequenceEnrollments)
    .innerJoin(
      glyphSequences,
      and(
        eq(glyphSequences.id, glyphSequenceEnrollments.sequenceId),
        eq(glyphSequences.ownerId, ownerId),
        ne(glyphSequences.status, 'archived'),
      ),
    )
    .where(
      and(
        eq(glyphSequenceEnrollments.ownerId, ownerId),
        inArray(glyphSequenceEnrollments.status, SEQUENCE_STATUSES),
      ),
    );
  const [emailCounts] = await tx
    .select({
      draftEmails: sql<number>`count(*) filter (where ${glyphMessages.status} = 'draft')::int`,
      sendingEmails: sql<number>`count(*) filter (where ${glyphMessages.status} = 'sending')::int`,
      uncertainEmails: sql<number>`count(*) filter (where ${glyphMessages.status} = 'uncertain')::int`,
      failedEmails: sql<number>`count(*) filter (where ${glyphMessages.status} = 'failed')::int`,
    })
    .from(glyphMessages)
    .where(
      and(
        eq(glyphMessages.ownerId, ownerId),
        isNull(glyphMessages.archivedAt),
      ),
    );

  return {
    activeSequences: activeSequenceCount?.total ?? 0,
    ...enrollmentCounts,
    ...emailCounts,
  };
}

function emptyCounts(statuses: readonly string[]) {
  return Object.fromEntries(statuses.map((status) => [status, 0]));
}

function messageWhere(tx: OwnerTransaction, ownerId: string) {
  return and(
    eq(glyphMessages.ownerId, ownerId),
    isNull(glyphMessages.archivedAt),
    inArray(glyphMessages.status, EMAIL_STATUSES),
    notExists(
      tx
        .select({ id: glyphSequenceAttempts.id })
        .from(glyphSequenceAttempts)
        .where(
          and(
            eq(glyphSequenceAttempts.ownerId, ownerId),
            eq(glyphSequenceAttempts.messageId, glyphMessages.id),
          ),
        ),
    ),
  )!;
}

export async function listOwnerOutboundQueue(
  ownerId: string,
  params: { limit: number; offset: number },
) {
  let reviewAccess: 'available' | 'restricted' = 'available';
  try {
    await requireIndividualReviewer(ownerId);
  } catch (error) {
    if (!(error instanceof IndividualSequenceError) || error.status !== 403)
      throw error;
    reviewAccess = 'restricted';
  }

  return withOwnerTransaction(ownerId, async (tx) => {
    const messagesWhere = messageWhere(tx, ownerId);
    const emailCounts = await tx
      .select({ status: glyphMessages.status, total: count() })
      .from(glyphMessages)
      .where(messagesWhere)
      .groupBy(glyphMessages.status);
    const sequenceCounts = await tx
      .select({ status: effectiveSequenceStatus, total: count() })
      .from(glyphSequenceEnrollments)
      .innerJoin(
        glyphSequences,
        and(
          eq(glyphSequences.id, glyphSequenceEnrollments.sequenceId),
          eq(glyphSequences.ownerId, ownerId),
          ne(glyphSequences.status, 'archived'),
        ),
      )
      .where(
        and(
          eq(glyphSequenceEnrollments.ownerId, ownerId),
          inArray(glyphSequenceEnrollments.status, SEQUENCE_STATUSES),
        ),
      )
      .groupBy(effectiveSequenceStatus);

    let individualPendingReview = 0;
    if (reviewAccess === 'available') {
      const [reviewCount] = await tx
        .select({ total: count() })
        .from(glyphIndividualDrafts)
        .innerJoin(
          glyphIndividualBatches,
          and(
            eq(glyphIndividualBatches.id, glyphIndividualDrafts.batchId),
            eq(glyphIndividualBatches.ownerId, ownerId),
            isNull(glyphIndividualBatches.archivedAt),
          ),
        )
        .where(
          and(
            eq(glyphIndividualDrafts.ownerId, ownerId),
            eq(glyphIndividualDrafts.status, 'pending_review'),
            isNull(glyphIndividualDrafts.archivedAt),
          ),
        );
      individualPendingReview = reviewCount?.total ?? 0;
    }

    const email = emptyCounts(EMAIL_STATUSES);
    for (const row of emailCounts) email[row.status] = row.total;
    const sequences = emptyCounts(SEQUENCE_STATUSES);
    for (const row of sequenceCounts) sequences[row.status] = row.total;
    const summary = {
      emailDrafts: email.draft,
      emailSending: email.sending,
      emailUncertain: email.uncertain,
      emailFailed: email.failed,
      sequenceActive: sequences.active,
      sequencePaused: sequences.paused,
      sequenceProcessing: sequences.processing,
      sequenceNeedsAttention: sequences.needs_attention,
      individualPendingReview,
      total:
        Object.values(email).reduce((sum, value) => sum + value, 0) +
        Object.values(sequences).reduce((sum, value) => sum + value, 0) +
        individualPendingReview,
    };

    const emailRows = tx
      .select({
        id: glyphMessages.id,
        source: sql<string>`'email'`.as('source'),
        status: glyphMessages.status,
        recipientName: glyphMessages.recipientName,
        recipientEmail: glyphMessages.recipientEmail,
        label: glyphMessages.subject,
        sequenceId: sql<string | null>`null`.as('sequenceId'),
        stepNumber: sql<number | null>`null`.as('stepNumber'),
        createdAt: glyphMessages.createdAt,
        scheduledAt: sql<Date | null>`null`.as('scheduledAt'),
        sortAt: sql<Date>`${glyphMessages.createdAt}`.as('sortAt'),
      })
      .from(glyphMessages)
      .where(messagesWhere);
    const sequenceRows = tx
      .select({
        id: glyphSequenceEnrollments.id,
        source: sql<string>`'sequence'`.as('source'),
        status: effectiveSequenceStatus,
        recipientName: glyphSequenceEnrollments.contactName,
        recipientEmail: glyphSequenceEnrollments.contactEmail,
        label: glyphSequences.name,
        sequenceId: glyphSequences.id,
        stepNumber:
          sql<number>`(${glyphSequenceEnrollments.nextStep} + 1)::int`.as(
            'stepNumber',
          ),
        createdAt: glyphSequenceEnrollments.createdAt,
        scheduledAt: glyphSequenceEnrollments.nextAt,
        sortAt: sql<Date>`${glyphSequenceEnrollments.nextAt}`.as('sortAt'),
      })
      .from(glyphSequenceEnrollments)
      .innerJoin(
        glyphSequences,
        and(
          eq(glyphSequences.id, glyphSequenceEnrollments.sequenceId),
          eq(glyphSequences.ownerId, ownerId),
          ne(glyphSequences.status, 'archived'),
        ),
      )
      .where(
        and(
          eq(glyphSequenceEnrollments.ownerId, ownerId),
          inArray(glyphSequenceEnrollments.status, SEQUENCE_STATUSES),
        ),
      );
    const reviewRows = tx
      .select({
        id: glyphIndividualDrafts.id,
        source: sql<string>`'individual_review'`.as('source'),
        status: glyphIndividualDrafts.status,
        recipientName:
          sql<string>`${glyphIndividualDrafts.firstName} || ' ' || ${glyphIndividualDrafts.lastName}`.as(
            'recipientName',
          ),
        recipientEmail: glyphIndividualDrafts.email,
        label:
          sql<string>`coalesce(${glyphIndividualBatches.batchName}, 'Individual lead cohort')`.as(
            'label',
          ),
        sequenceId: sql<string | null>`null`.as('sequenceId'),
        stepNumber: sql<number | null>`null`.as('stepNumber'),
        createdAt: glyphIndividualDrafts.createdAt,
        scheduledAt: sql<Date | null>`null`.as('scheduledAt'),
        sortAt: sql<Date>`${glyphIndividualDrafts.updatedAt}`.as('sortAt'),
      })
      .from(glyphIndividualDrafts)
      .innerJoin(
        glyphIndividualBatches,
        and(
          eq(glyphIndividualBatches.id, glyphIndividualDrafts.batchId),
          eq(glyphIndividualBatches.ownerId, ownerId),
          isNull(glyphIndividualBatches.archivedAt),
        ),
      )
      .where(
        and(
          eq(glyphIndividualDrafts.ownerId, ownerId),
          eq(glyphIndividualDrafts.status, 'pending_review'),
          isNull(glyphIndividualDrafts.archivedAt),
          reviewAccess === 'available' ? sql`true` : sql`false`,
        ),
      );
    const queue = unionAll(emailRows, sequenceRows, reviewRows).as(
      'outbound_queue',
    );
    const rows = await tx
      .select()
      .from(queue)
      .orderBy(asc(queue.sortAt), asc(queue.source), asc(queue.id))
      .limit(params.limit)
      .offset(params.offset);

    return {
      summary,
      reviewAccess,
      items: rows.map((row) => ({
        id: row.id,
        source: row.source,
        status: row.status,
        recipientName: row.recipientName,
        recipientEmail: row.recipientEmail,
        label: row.label,
        sequenceId: row.sequenceId,
        stepNumber: row.stepNumber,
        createdAt: row.createdAt,
        scheduledAt: row.scheduledAt,
      })),
      pagination: {
        limit: params.limit,
        offset: params.offset,
        total: summary.total,
        hasMore: params.offset + rows.length < summary.total,
      },
    };
  });
}
