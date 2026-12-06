import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { glyphMcpOAuthProvider } from './mcp-oauth-provider';
import {
  MCP_COMPANY_RESEARCH_SCOPE,
  MCP_PUBLIC_ORIGIN,
  MCP_RESOURCE_URL,
  requestedScopes,
} from './mcp-oauth-config';
import { mcpRedirectUriMatches } from './mcp-oauth-policy';

const requestSchema = z
  .object({
    redirectUri: z.string().min(1).max(2048),
    state: z.string().min(16).max(1024),
    codeChallenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  })
  .strict();

function toolError(text: string) {
  return { isError: true, content: [{ type: 'text' as const, text }] };
}

export function registerMcpConnectionTools(
  server: McpServer,
  clientId: string,
  currentScopes: string[],
) {
  server.registerTool(
    'request_company_research_reauthorization',
    {
      title: 'Request company research access',
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      description:
        'Create a Glyph OAuth authorization link that preserves this client’s current scopes and requests glyph:company:research. Supply this registered client’s redirect URI, a fresh random state, and its S256 PKCE code challenge; the client must retain the matching verifier. The Glyph account owner must open the link, sign in, and explicitly approve consent. This tool does not grant access or change the current token.',
      inputSchema: requestSchema,
    },
    async (input) => {
      try {
        const client =
          await glyphMcpOAuthProvider.clientsStore.getClient(clientId);
        if (
          !client ||
          !client.redirect_uris.some((registered) =>
            mcpRedirectUriMatches(input.redirectUri, registered),
          )
        ) {
          return toolError(
            'Use a redirect URI registered to this Glyph MCP client.',
          );
        }

        const scopes = requestedScopes([
          ...new Set([...currentScopes, MCP_COMPANY_RESEARCH_SCOPE]),
        ]);
        const authorizationUrl = new URL('/authorize', MCP_PUBLIC_ORIGIN);
        authorizationUrl.search = new URLSearchParams({
          response_type: 'code',
          client_id: clientId,
          redirect_uri: input.redirectUri,
          state: input.state,
          code_challenge: input.codeChallenge,
          code_challenge_method: 'S256',
          scope: scopes.join(' '),
          resource: MCP_RESOURCE_URL.href,
        }).toString();

        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                authorizationUrl: authorizationUrl.href,
                requestedScopes: scopes,
                ownerApprovalRequired: true,
              }),
            },
          ],
        };
      } catch {
        return toolError(
          'Glyph could not prepare a safe reauthorization request.',
        );
      }
    },
  );
}
