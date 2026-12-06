import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { companyDetail, listCompanies } from './companies';
import {
  boundedSearch,
  pageResult,
  querySchema,
  READ_ONLY,
  safeCompany,
  safeRead,
} from './mcp-tool-shared';

export function registerMcpCompanyTools(server: McpServer, userId: string) {
  server.registerTool(
    'search_companies',
    {
      title: 'Search Glyph companies',
      annotations: READ_ONLY,
      description:
        'Search shared Glyph company profiles. Does not return private correspondence or account credentials.',
      inputSchema: querySchema,
    },
    safeRead(async ({ query, offset = 0 }) => {
      const result = await listCompanies(
        userId,
        offset,
        boundedSearch(query),
        'name',
        true,
      );
      return pageResult({
        total: result.total,
        offset: result.offset,
        limit: Math.min(result.limit, 50),
        companies: result.companies.map(safeCompany),
      });
    }),
  );

  server.registerTool(
    'get_company',
    {
      title: 'Read a shared Glyph company',
      annotations: READ_ONLY,
      description:
        'Read a shared company profile and contact identities for its domain. Does not return private correspondence.',
      inputSchema: {
        companyId: z.string().trim().min(1).max(253).optional(),
        domain: z.string().trim().min(1).max(253).optional(),
      },
    },
    safeRead(async ({ companyId, domain }) => {
      const detail = await companyDetail(
        userId,
        companyId ?? domain ?? '',
        0,
        true,
      );
      return pageResult(
        detail
          ? {
              company: safeCompany(detail.company),
              contacts: detail.contacts.map(
                ({ id, firstName, lastName, email, emailSuffix }) => ({
                  id,
                  firstName,
                  lastName,
                  email,
                  company: emailSuffix,
                }),
              ),
              salesforceContacts: detail.salesforceContacts,
              totalContacts: detail.totalContacts,
              totalSalesforceContacts: detail.totalSalesforceContacts,
            }
          : { error: 'Company not found.' },
      );
    }),
  );
}
