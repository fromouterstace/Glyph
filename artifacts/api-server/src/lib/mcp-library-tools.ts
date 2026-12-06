import {
  and,
  desc,
  eq,
  ilike,
  inArray,
  isNotNull,
  isNull,
  or,
} from 'drizzle-orm';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { glyphAttachments } from '@workspace/db';
import { downloadSharedLibraryFile, libraryCohorts } from './library';
import { withSharedReadTransaction } from './shared-read-database';
import {
  boundedSearch,
  documentIdSchema,
  MAX_LIBRARY_TEXT_BYTES,
  pageResult,
  PAGE_SIZE,
  querySchema,
  READ_ONLY,
  safeRead,
} from './mcp-tool-shared';

export function registerMcpLibraryTools(server: McpServer, userId: string) {
  server.registerTool(
    'search_library_documents',
    {
      title: 'Search Glyph Library',
      annotations: READ_ONLY,
      description:
        'Search shared Library document metadata. Only documents explicitly included in the Glyph Library are available, not ordinary email attachments.',
      inputSchema: querySchema,
    },
    safeRead(async ({ query, offset = 0 }) => {
      const term = boundedSearch(query);
      const pattern = `%${term.replace(/[\\%_]/g, '\\$&')}%`;
      const documents = await withSharedReadTransaction(userId, (tx) =>
        tx
          .select({
            id: glyphAttachments.id,
            name: glyphAttachments.name,
            size: glyphAttachments.size,
            contentType: glyphAttachments.contentType,
            category: glyphAttachments.libraryCategory,
            cohort: glyphAttachments.libraryCohort,
            createdAt: glyphAttachments.createdAt,
          })
          .from(glyphAttachments)
          .where(
            and(
              or(
                inArray(glyphAttachments.libraryCategory, [
                  'foundational',
                  'sales',
                ]),
                inArray(glyphAttachments.libraryCohort, [...libraryCohorts]),
              ),
              isNotNull(glyphAttachments.generation),
              isNull(glyphAttachments.retiredAt),
              term ? ilike(glyphAttachments.name, pattern) : undefined,
            ),
          )
          .orderBy(desc(glyphAttachments.createdAt), desc(glyphAttachments.id))
          .limit(PAGE_SIZE)
          .offset(offset),
      );
      return pageResult({
        offset,
        limit: PAGE_SIZE,
        documents: documents.map(({ cohort, createdAt, ...document }) => ({
          ...document,
          category: cohort ?? document.category,
          createdAt: createdAt.toISOString(),
        })),
      });
    }),
  );

  server.registerTool(
    'read_library_document',
    {
      title: 'Read a text Library document',
      annotations: READ_ONLY,
      description:
        'Read a shared Glyph Library document only when it is plain text and at most 32 KiB. Binary files and ordinary email attachments are not exposed.',
      inputSchema: documentIdSchema,
    },
    safeRead(async ({ id }) => {
      const document = await sharedLibraryDocument(userId, id);
      if (!document)
        return pageResult({ error: 'Library document not found.' });
      if (
        document.size > MAX_LIBRARY_TEXT_BYTES ||
        !/^text\/(plain|markdown|csv|yaml|xml)$|^application\/(json|yaml|xml)$/.test(
          document.contentType,
        )
      ) {
        return pageResult({
          error: 'Only text Library documents up to 32 KiB can be read.',
        });
      }
      const file = await downloadSharedLibraryFile(userId, id);
      if (file.content.byteLength > MAX_LIBRARY_TEXT_BYTES)
        return pageResult({
          error: 'Library document exceeds the read limit.',
        });
      return pageResult({
        id,
        name: document.name,
        content: new TextDecoder('utf-8', { fatal: false }).decode(
          file.content,
        ),
      });
    }),
  );
}

async function sharedLibraryDocument(userId: string, id: string) {
  return withSharedReadTransaction(userId, async (tx) => {
    const [file] = await tx
      .select({
        id: glyphAttachments.id,
        name: glyphAttachments.name,
        size: glyphAttachments.size,
        contentType: glyphAttachments.contentType,
        category: glyphAttachments.libraryCategory,
        cohort: glyphAttachments.libraryCohort,
        createdAt: glyphAttachments.createdAt,
      })
      .from(glyphAttachments)
      .where(
        and(
          eq(glyphAttachments.id, id),
          isNull(glyphAttachments.retiredAt),
          isNotNull(glyphAttachments.generation),
          or(
            inArray(glyphAttachments.libraryCategory, [
              'foundational',
              'sales',
            ]),
            inArray(glyphAttachments.libraryCohort, [...libraryCohorts]),
          ),
        ),
      )
      .limit(1);
    return file ?? null;
  });
}
