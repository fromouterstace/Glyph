import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  configureResearch,
  discoverCompanyResearch,
  researchSettings,
} from './company-research-discovery';
import {
  companyResearchView,
  listCompanyResearchJobs,
} from './company-research';
import {
  claimCompanyResearch,
  completeCompanyResearch,
  failCompanyResearch,
} from './company-research-claims';
import {
  CompanyResearchError,
  researchClaimInput,
  researchCompleteInput,
  researchFailureInput,
} from './company-research-policy';

const annotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};
function operation(work: (input: unknown) => Promise<unknown>) {
  return async (input: unknown) => {
    try {
      const data = await work(input);
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(data) }],
      };
    } catch (error) {
      const text =
        error instanceof CompanyResearchError
          ? error.message
          : error instanceof z.ZodError
            ? 'Invalid research input. Check the documented schema, individual ad links, evidence and group limits.'
            : 'Research operation was not confirmed. Check status before retrying with the same claimId and identical result.';
      return { isError: true, content: [{ type: 'text' as const, text }] };
    }
  };
}
export function registerCompanyResearchTools(
  server: McpServer,
  ownerId: string,
) {
  server.registerTool(
    'configure_company_research',
    {
      title: 'Configure company research',
      annotations,
      description:
        'Explicitly enable or disable automatic NEW-company research for your Glyph account. Existing companies are baselined before initial enabling returns. Glyph automatically detects new companies every five seconds and queues each once, independently of MCP discovery calls. A running Frevana worker must claim the jobs to perform research; Glyph makes no outside research calls or sends. Disabling stops new claims; already claimed work may finish.',
      inputSchema: z.object({ enabled: z.boolean() }).strict(),
    },
    operation((raw) =>
      configureResearch(
        ownerId,
        z.object({ enabled: z.boolean() }).strict().parse(raw).enabled,
      ),
    ),
  );
  const listing = z
    .object({
      offset: z.number().int().min(0).max(100_000).default(0),
      limit: z.number().int().min(1).max(50).default(20),
      status: z.enum(['pending', 'claimed', 'completed', 'failed']).optional(),
    })
    .strict();
  server.registerTool(
    'list_company_research_jobs',
    {
      title: 'Discover and list company research jobs',
      annotations,
      description:
        'Advance one bounded 200-company keyset scan, then list YOUR queue only. Covers shared contact- and Salesforce-derived company IDs without exposing contact emails. First scan baselines existing companies as observed; later scans queue new identities. Repeated calls are duplicate-safe. No research is performed by Glyph. Default status excludes observed/completed jobs. Poll on a schedule and respect Retry-After.',
      inputSchema: listing,
    },
    operation(async (raw) => {
      const input = listing.parse(raw);
      const discovery = await discoverCompanyResearch(ownerId);
      return {
        ...(await listCompanyResearchJobs(
          ownerId,
          input.offset,
          input.limit,
          input.status,
        )),
        discovery,
      };
    }),
  );
  server.registerTool(
    'claim_company_research',
    {
      title: 'Claim one company for research',
      annotations,
      description:
        'Claim one pending or expired job for 60 minutes. Supply a new client-generated UUID claimId and reuse EXACTLY that ID after uncertain responses. A retry returns its current job, even completed; inspect status and expiry before work. A null job means wait and poll discovery. Claims never include private contact details. After five expired attempts a job is held failed for manual retry.',
      inputSchema: researchClaimInput,
    },
    operation((raw) => claimCompanyResearch(ownerId, raw)),
  );
  server.registerTool(
    'complete_company_research',
    {
      title: 'Save company ad and technology findings',
      annotations,
      description:
        'Save under an unexpired OWN claim. Records each ad DIRECT link (Meta library id or Google advertiser/creative URL), not search links; max3 featured/platform and3 improvement candidates overall. Both Google+Meta and all6 website platforms required; uncertain/blocked checks must be unable_to_verify. Evidence HTTPS URLs required for detected/not-detected technologies. Findings are agent-reported, not independently validated by Glyph; no selection reasons, recommendations, performance claims or contact data. Identical claim/result retries are safe. Completed records cannot be overwritten or deleted. Does not change company, Salesforce, email or MCP records.',
      inputSchema: researchCompleteInput,
    },
    operation((raw) => completeCompanyResearch(ownerId, raw)),
  );
  server.registerTool(
    'fail_company_research',
    {
      title: 'Report company research could not finish',
      annotations,
      description:
        'Release your active claim as failed using source_unavailable, identity_ambiguous, or agent_error. Never mark a blocked source as no ads. Identical failure retries are safe. Manual retry is available in Glyph; nothing is deleted.',
      inputSchema: researchFailureInput,
    },
    operation((raw) => failCompanyResearch(ownerId, raw)),
  );
  server.registerTool(
    'get_company_research',
    {
      title: 'Read company research and configuration',
      annotations: { ...annotations, readOnlyHint: true },
      description:
        'Read shared completed ad/technology findings for a company plus YOUR private queue status and configuration. No contact details, other-owner queue metadata, claim IDs or credentials.',
      inputSchema: z.object({ companyId: z.string().min(1).max(253) }).strict(),
    },
    operation(async (raw) => ({
      ...(await companyResearchView(
        ownerId,
        z
          .object({ companyId: z.string().min(1).max(253) })
          .strict()
          .parse(raw).companyId,
      )),
      settings: await researchSettings(ownerId).then(
        ({ enabled, baselineComplete }) => ({ enabled, baselineComplete }),
      ),
    })),
  );
}
