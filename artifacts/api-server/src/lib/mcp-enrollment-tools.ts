import { asc, desc, eq } from 'drizzle-orm';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { glyphSequenceEnrollments, glyphSequences } from '@workspace/db';
import { z } from 'zod';
import { withSharedReadTransaction } from './shared-read-database';
import { pageResult, PAGE_SIZE, READ_ONLY, safeRead } from './mcp-tool-shared';

type EnrollmentReadResult = {
  sequence: { id: string; name: string };
  enrollments: Array<{
    name: string | null;
    email: string;
    status: string;
  }>;
} | null;

export function registerSequenceEnrollmentReadTool(
  server: McpServer,
  userId: string,
) {
  server.registerTool(
    'list_sequence_enrollments',
    {
      title: 'List shared sequence enrollees',
      annotations: READ_ONLY,
      description:
        'List names, email addresses, and enrollment statuses for one shared sequence. Does not return personalized message copy, sender mailbox details, or provider diagnostics.',
      inputSchema: {
        sequenceId: z.string().uuid(),
        offset: z.number().int().min(0).max(100_000).optional(),
      },
    },
    safeRead(async ({ sequenceId, offset = 0 }) => {
      const result = await withSharedReadTransaction(userId, async (tx) => {
        const [sequence] = await tx
          .select({
            id: glyphSequences.id,
            name: glyphSequences.name,
          })
          .from(glyphSequences)
          .where(eq(glyphSequences.id, sequenceId))
          .limit(1);
        if (!sequence) return null;

        const enrollments = await tx
          .select({
            name: glyphSequenceEnrollments.contactName,
            email: glyphSequenceEnrollments.contactEmail,
            status: glyphSequenceEnrollments.status,
          })
          .from(glyphSequenceEnrollments)
          .where(eq(glyphSequenceEnrollments.sequenceId, sequenceId))
          .orderBy(
            desc(glyphSequenceEnrollments.createdAt),
            asc(glyphSequenceEnrollments.id),
          )
          .limit(PAGE_SIZE + 1)
          .offset(offset);
        return { sequence, enrollments };
      });
      return pageResult(enrollmentPage(result, offset));
    }),
  );
}

function enrollmentPage(result: EnrollmentReadResult, offset: number) {
  if (!result) return { error: 'Sequence not found.' };
  const hasMore = result.enrollments.length > PAGE_SIZE;
  return {
    sequenceId: result.sequence.id,
    sequenceName: result.sequence.name,
    offset,
    limit: PAGE_SIZE,
    hasMore,
    enrollments: result.enrollments
      .slice(0, PAGE_SIZE)
      .map(({ name, email, status }) => ({ name, email, status })),
  };
}
