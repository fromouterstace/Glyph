import { and, desc, eq, isNotNull } from 'drizzle-orm';
import {
  glyphIndividualBatches as batches,
  glyphIndividualDrafts as drafts,
  glyphSequences as sequences,
} from '@workspace/db';
import type { OwnerTransaction } from './owner-database';

// These report IDs derive from approved intake records, not stored sending
// groups. Their dedicated control route is separate from report reads.
// Archived intake records retain reporting for their already-approved children.
export async function listCohortReports(
  tx: OwnerTransaction,
  ownerId: string,
  id?: string,
) {
  const rows = await tx
    .select({
      id: batches.id,
      name: batches.batchName,
      createdAt: batches.createdAt,
      updatedAt: drafts.updatedAt,
      sequenceId: sequences.id,
    })
    .from(batches)
    .innerJoin(
      drafts,
      and(eq(drafts.batchId, batches.id), eq(drafts.ownerId, ownerId)),
    )
    .innerJoin(
      sequences,
      and(eq(sequences.id, drafts.sequenceId), eq(sequences.ownerId, ownerId)),
    )
    .where(
      and(
        eq(batches.ownerId, ownerId),
        eq(batches.status, 'complete'),
        eq(drafts.status, 'approved'),
        isNotNull(batches.batchName),
        id ? eq(batches.id, id) : undefined,
      ),
    )
    .orderBy(desc(batches.createdAt), drafts.sequenceId);
  const reports = new Map<
    string,
    {
      id: string;
      name: string;
      reportType: 'cohort';
      revision: number;
      sequenceIds: string[];
      createdAt: string;
      updatedAt: string;
    }
  >();
  for (const row of rows) {
    const name = row.name?.trim();
    if (!name) continue;
    const report = reports.get(row.id) ?? {
      id: row.id,
      name,
      reportType: 'cohort' as const,
      revision: 1,
      sequenceIds: [],
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.createdAt.toISOString(),
    };
    if (!report.sequenceIds.includes(row.sequenceId))
      report.sequenceIds.push(row.sequenceId);
    const updatedAt = row.updatedAt.toISOString();
    if (updatedAt > report.updatedAt) report.updatedAt = updatedAt;
    reports.set(row.id, report);
  }
  return [...reports.values()];
}
