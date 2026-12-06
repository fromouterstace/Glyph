import {
  and,
  asc,
  desc,
  eq,
  ilike,
  inArray,
  isNotNull,
  isNull,
  or,
} from 'drizzle-orm';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import {
  glyphAttachments,
  glyphContacts,
  glyphSequenceEnrollments,
  glyphSequences,
} from '@workspace/db';
import type { SequenceSnapshotStep } from '@workspace/db';
import { downloadSharedLibraryFile } from './library';
import { companyDetail, listCompanies } from './companies';
import { listCrmRecords } from './crm';
import { libraryCohorts } from './library';
import { withSharedReadTransaction } from './shared-read-database';
import { registerGlyphActivityMcpTools } from './mcp-activity-tools';
import { registerIndividualSequenceTools } from './mcp-individual-sequence-tools';
import { registerCompanyResearchTools } from './mcp-company-research-tools';

const querySchema = z.object({
  query: z.string().trim().max(120).optional(),
  offset: z.number().int().min(0).max(100_000).optional(),
});
const sequenceIdSchema = z.object({
  id: z.string().uuid(),
});
const documentIdSchema = z.object({
  id: z.string().uuid(),
});
const PAGE_SIZE = 50;
const MAX_LIBRARY_TEXT_BYTES = 32 * 1024;
const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

function pageResult(value: unknown) {
  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(value),
      },
    ],
  };
}

function safeRead<T>(handler: (input: T) => Promise<CallToolResult>) {
  return async (input: T): Promise<CallToolResult> => {
    try {
      return await handler(input);
    } catch {
      return {
        isError: true,
        content: [
          {
            type: 'text',
            text: 'Glyph could not complete this read. Try again shortly.',
          },
        ],
      };
    }
  };
}

function boundedSearch(value: string | undefined) {
  return value?.trim().slice(0, 120) ?? '';
}

function safeCompany(company: {
  id: string;
  domain: string | null;
  name: string;
  website: string;
  contactCount: number;
}) {
  return {
    id: company.id,
    domain: company.domain,
    name: company.name,
    website: company.website,
    contactCount: company.contactCount,
  };
}

function safeSequenceStep(step: SequenceSnapshotStep) {
  const copy = (value: {
    subject: string;
    body: string;
    bodyHtml?: string | null;
  }) => ({
    subject: value.subject.slice(0, 500),
    body: value.body.slice(0, 3_000),
  });
  return {
    delayHours: step.delayHours,
    ...copy(step),
    ...(step.variantB ? { variantB: copy(step.variantB) } : {}),
  };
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

function registerSequenceEnrollmentReadTool(server: McpServer, userId: string) {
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

      if (!result) return pageResult({ error: 'Sequence not found.' });
      const hasMore = result.enrollments.length > PAGE_SIZE;
      return pageResult({
        sequenceId: result.sequence.id,
        sequenceName: result.sequence.name,
        offset,
        limit: PAGE_SIZE,
        hasMore,
        enrollments: result.enrollments
          .slice(0, PAGE_SIZE)
          .map(({ name, email, status }) => ({ name, email, status })),
      });
    }),
  );
}

export function registerGlyphMcpTools(
  server: McpServer,
  userId: string,
  activityAccess = false,
  individualDraftAccess = false,
  sequenceEnrollmentReadAccess = false,
  companyResearchAccess = false,
) {
  if (companyResearchAccess) registerCompanyResearchTools(server, userId);
  if (activityAccess) registerGlyphActivityMcpTools(server, userId);
  if (individualDraftAccess) registerIndividualSequenceTools(server, userId);
  if (sequenceEnrollmentReadAccess)
    registerSequenceEnrollmentReadTool(server, userId);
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
        limit: Math.min(result.limit, PAGE_SIZE),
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
        limit: Math.min(result.limit, PAGE_SIZE),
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
          .limit(PAGE_SIZE)
          .offset(offset),
      );
      return pageResult({ offset, limit: PAGE_SIZE, items: contacts });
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
        limit: Math.min(result.limit, PAGE_SIZE),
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
      const id = companyId ?? domain ?? '';
      const detail = await companyDetail(userId, id, 0, true);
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
