import { eq, ilike, or } from 'drizzle-orm';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { glyphContacts } from '@workspace/db';
import { withSharedReadTransaction } from './shared-read-database';
import {
  boundedSearch,
  pageResult,
  querySchema,
  READ_ONLY,
  safeRead,
} from './mcp-tool-shared';

export function registerMcpContactTools(server: McpServer, userId: string) {
  server.registerTool(
    'search_contacts',
    {
      title: 'Search Glyph contacts',
      annotations: READ_ONLY,
      description:
        'Search shared Glyph contacts. Returns contact identity fields only, not message bodies, tracking histories, or mailbox data.',
      inputSchema: querySchema,
    },
    safeRead(async ({ query, offset = 0 }) => {
      const term = boundedSearch(query);
      const pattern = `%${term.replace(/[\\%_]/g, '\\$&')}%`;
      const predicate = term
        ? or(
            ilike(glyphContacts.firstName, pattern),
            ilike(glyphContacts.lastName, pattern),
            ilike(glyphContacts.email, pattern),
            ilike(glyphContacts.emailSuffix, pattern),
          )
        : undefined;
      const contacts = await withSharedReadTransaction(userId, (tx) =>
        tx
          .select({
            id: glyphContacts.id,
            firstName: glyphContacts.firstName,
            lastName: glyphContacts.lastName,
            email: glyphContacts.email,
            company: glyphContacts.emailSuffix,
          })
          .from(glyphContacts)
          .where(predicate)
          .orderBy(glyphContacts.lastName, glyphContacts.firstName)
          .limit(50)
          .offset(offset),
      );
      return pageResult({ offset, limit: 50, items: contacts });
    }),
  );

  server.registerTool(
    'get_contact',
    {
      title: 'Read a shared Glyph contact',
      annotations: READ_ONLY,
      description:
        'Look up one shared contact by ID. Returns identity fields only, not message bodies, tracking histories, or mailbox data.',
      inputSchema: { id: z.string().uuid() },
    },
    safeRead(async ({ id }) => {
      const [contact] = await withSharedReadTransaction(userId, (tx) =>
        tx
          .select({
            id: glyphContacts.id,
            firstName: glyphContacts.firstName,
            lastName: glyphContacts.lastName,
            email: glyphContacts.email,
            company: glyphContacts.emailSuffix,
          })
          .from(glyphContacts)
          .where(eq(glyphContacts.id, id))
          .limit(1),
      );
      return pageResult(contact ?? { error: 'Contact not found.' });
    }),
  );
}
