import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { listCrmRecords } from './crm';
import {
  boundedSearch,
  pageResult,
  querySchema,
  READ_ONLY,
  safeRead,
} from './mcp-tool-shared';

export function registerMcpCrmTools(server: McpServer, userId: string) {
  server.registerTool(
    'search_leads',
    {
      title: 'Search Glyph leads',
      annotations: READ_ONLY,
      description:
        'Search shared Glyph lead records. Returns names, email, company domain, and stage only; never returns private Gmail correspondence.',
      inputSchema: querySchema,
    },
    safeRead(async ({ query, offset = 0 }) => {
      const result = await listCrmRecords(
        userId,
        { section: 'leads', search: boundedSearch(query), offset },
        true,
      );
      return pageResult({
        total: result.total,
        offset: result.offset,
        limit: Math.min(result.limit, 50),
        items: result.items.map((item) => ({
          id: item.contactId,
          name: item.name,
          email: item.email,
          company: item.company,
          stage: item.stage,
        })),
      });
    }),
  );

  server.registerTool(
    'get_lead',
    {
      title: 'Read a shared Glyph lead',
      annotations: READ_ONLY,
      description:
        'Look up one shared Glyph lead by exact email address. Returns identity and stage fields, never private Gmail correspondence.',
      inputSchema: {
        email: z.string().trim().email().max(254),
      },
    },
    safeRead(async ({ email }) => {
      const result = await listCrmRecords(
        userId,
        { section: 'leads', search: email, offset: 0 },
        true,
      );
      const lead = result.items.find(
        (item) => item.email.toLowerCase() === email.toLowerCase(),
      );
      return pageResult(
        lead
          ? {
              id: lead.contactId,
              name: lead.name,
              email: lead.email,
              company: lead.company,
              stage: lead.stage,
            }
          : { error: 'Lead not found.' },
      );
    }),
  );

  server.registerTool(
    'search_my_opportunities',
    {
      title: 'Search my opportunities',
      annotations: READ_ONLY,
      description:
        'Search only the authenticated Glyph user’s owner-private opportunities. The user identity comes from OAuth, not tool arguments.',
      inputSchema: querySchema,
    },
    safeRead(async ({ query, offset = 0 }) => {
      const result = await listCrmRecords(
        userId,
        { section: 'opportunities', search: boundedSearch(query), offset },
        false,
      );
      return pageResult({
        total: result.total,
        offset: result.offset,
        limit: Math.min(result.limit, 50),
        items: result.items.map((item) => ({
          id: item.contactId,
          name: item.name,
          email: item.email,
          company: item.company,
          stage: item.stage,
          closedOutcome: item.closedOutcome,
        })),
      });
    }),
  );
}
