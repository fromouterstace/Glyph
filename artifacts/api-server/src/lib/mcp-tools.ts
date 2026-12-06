import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerGlyphActivityMcpTools } from './mcp-activity-tools';
import { registerMcpConnectionTools } from './mcp-connection-tools';
import { registerCompanyResearchTools } from './mcp-company-research-tools';
import { registerMcpCompanyTools } from './mcp-company-tools';
import { registerMcpContactTools } from './mcp-contact-tools';
import { registerMcpCrmTools } from './mcp-crm-tools';
import { registerSequenceEnrollmentReadTool } from './mcp-enrollment-tools';
import { registerMcpLibraryTools } from './mcp-library-tools';
import { registerIndividualSequenceTools } from './mcp-individual-sequence-tools';
import { registerMcpSequenceTools } from './mcp-sequence-tools';

export type GlyphMcpToolAccess = {
  clientId?: string;
  scopes?: string[];
  activity?: boolean;
  individualDrafts?: boolean;
  sequenceEnrollments?: boolean;
  companyResearch?: boolean;
};

export function registerGlyphMcpTools(
  server: McpServer,
  userId: string,
  access: GlyphMcpToolAccess = {},
) {
  if (access.clientId && !access.companyResearch)
    registerMcpConnectionTools(server, access.clientId, access.scopes ?? []);
  registerMcpCrmTools(server, userId);
  registerMcpContactTools(server, userId);
  registerMcpCompanyTools(server, userId);
  registerMcpSequenceTools(server, userId);
  registerMcpLibraryTools(server, userId);

  if (access.companyResearch) registerCompanyResearchTools(server, userId);
  if (access.activity) registerGlyphActivityMcpTools(server, userId);
  if (access.individualDrafts) registerIndividualSequenceTools(server, userId);
  if (access.sequenceEnrollments)
    registerSequenceEnrollmentReadTool(server, userId);
}
