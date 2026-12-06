import { desc, eq, ilike } from 'drizzle-orm';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { glyphSequences, type SequenceSnapshotStep } from '@workspace/db';
import { withSharedReadTransaction } from './shared-read-database';
import {
  boundedSearch,
  pageResult,
  PAGE_SIZE,
  querySchema,
  READ_ONLY,
  safeRead,
  safeSequenceStep,
  sequenceIdSchema,
} from './mcp-tool-shared';

export function registerMcpSequenceTools(server: McpServer, userId: string) {
  server.registerTool(
    'list_sequences',
    {
      title: 'List shared Glyph sequences',
      annotations: READ_ONLY,
      description:
        'List shared sequence names, status, and step counts. Never returns enrollments or recipient-specific personalization snapshots.',
      inputSchema: querySchema,
    },
    safeRead(async ({ query, offset = 0 }) => {
      const term = boundedSearch(query).toLowerCase();
      const pattern = `%${term.replace(/[\\%_]/g, '\\$&')}%`;
      const sequences = await withSharedReadTransaction(userId, (tx) =>
        tx
          .select({
            id: glyphSequences.id,
            name: glyphSequences.name,
            status: glyphSequences.status,
            steps: glyphSequences.steps,
            createdAt: glyphSequences.createdAt,
          })
          .from(glyphSequences)
          .where(term ? ilike(glyphSequences.name, pattern) : undefined)
          .orderBy(desc(glyphSequences.createdAt))
          .limit(PAGE_SIZE)
          .offset(offset),
      );
      return pageResult({
        offset,
        limit: PAGE_SIZE,
        sequences: sequences.map((sequence) => ({
          id: sequence.id,
          name: sequence.name,
          status: sequence.status,
          stepCount: sequence.steps.length,
          createdAt: sequence.createdAt.toISOString(),
        })),
      });
    }),
  );

  server.registerTool(
    'get_sequence_copy',
    {
      title: 'Read shared sequence copy',
      annotations: READ_ONLY,
      description:
        'Read a shared sequence’s generic steps and copy. This tool never returns enrollment identities or resolved recipient-specific personalization.',
      inputSchema: sequenceIdSchema,
    },
    safeRead(async ({ id }) => {
      const [sequence] = await withSharedReadTransaction(userId, (tx) =>
        tx
          .select({
            id: glyphSequences.id,
            name: glyphSequences.name,
            status: glyphSequences.status,
            steps: glyphSequences.steps,
          })
          .from(glyphSequences)
          .where(eq(glyphSequences.id, id))
          .limit(1),
      );
      if (!sequence) return pageResult({ error: 'Sequence not found.' });
      return pageResult({
        id: sequence.id,
        name: sequence.name,
        status: sequence.status,
        steps: (sequence.steps as SequenceSnapshotStep[])
          .slice(0, 12)
          .map(safeSequenceStep),
      });
    }),
  );
}
