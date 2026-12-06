import { timingSafeEqual } from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { getAuth } from '@clerk/express';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { getOAuthProtectedResourceMetadataUrl } from '@modelcontextprotocol/sdk/server/auth/router.js';
import { requireBearerAuth } from '@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js';
import {
  createAuthorizationCode,
  getConsentCookie,
  glyphMcpOAuthProvider,
  MCP_CONSENT_COOKIE,
  MCP_PUBLIC_ORIGIN,
  MCP_RESOURCE_URL,
  MCP_SCOPE,
  MCP_ACTIVITY_SCOPE,
  MCP_SEQUENCE_DRAFT_SCOPE,
  MCP_SEQUENCE_ENROLLMENTS_READ_SCOPE,
  MCP_COMPANY_RESEARCH_SCOPE,
} from '../lib/mcp-oauth';
import { registerGlyphMcpTools } from '../lib/mcp-tools';
import {
  getTrustedRequestOrigin,
  isSameTrustedOrigin,
} from '../middlewares/clerkProxyMiddleware';
import { BoundedWindowRateLimit } from '../lib/mcp-rate-limit';

const router = Router();
// A 200-lead intake can include identity reads plus 20 draft chunks. Reserve
// a separate allowance for connection/discovery so tool traffic cannot make
// Claude's health checks look like an unresponsive server.
const TOOL_REQUEST_BUDGET = 240;
const PROTOCOL_REQUEST_BUDGET = 120;
const WINDOW_MS = 60_000;
const MAX_RATE_KEYS = 5_000;
const REQUEST_TIMEOUT_MS = 15_000;
// Bound validation work even when a small JSON body contains many tiny values.
// This leaves ample room for the existing ten-lead, three-email draft batches.
const MAX_TOOL_INPUT_ELEMENTS = 10_000;
const requestsByUser = new BoundedWindowRateLimit(
  TOOL_REQUEST_BUDGET,
  WINDOW_MS,
  MAX_RATE_KEYS,
);
const protocolRequestsByUser = new BoundedWindowRateLimit(
  PROTOCOL_REQUEST_BUDGET,
  WINDOW_MS,
  MAX_RATE_KEYS,
);
const PROTOCOL_METHODS = new Set([
  'initialize',
  'notifications/initialized',
  'ping',
  'tools/list',
]);
const protectedResourceMetadataUrl =
  getOAuthProtectedResourceMetadataUrl(MCP_RESOURCE_URL);

function hasActivityReadScope(req: Request) {
  return req.auth?.scopes?.includes(MCP_ACTIVITY_SCOPE) ?? false;
}
function hasSequenceDraftScope(req: Request) {
  return req.auth?.scopes?.includes(MCP_SEQUENCE_DRAFT_SCOPE) ?? false;
}
function hasSequenceEnrollmentReadScope(req: Request) {
  return (
    req.auth?.scopes?.includes(MCP_SEQUENCE_ENROLLMENTS_READ_SCOPE) ?? false
  );
}
function hasCompanyResearchScope(req: Request) {
  return req.auth?.scopes?.includes(MCP_COMPANY_RESEARCH_SCOPE) ?? false;
}

function constantTimeMatches(left: string, right: string) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

function redirectWithConsentResult(
  redirectUri: string,
  decision: 'approve' | 'deny',
  state: string | undefined,
  code?: string,
) {
  const target = new URL(redirectUri);
  if (decision === 'approve' && code) target.searchParams.set('code', code);
  else target.searchParams.set('error', 'access_denied');
  if (state) target.searchParams.set('state', state);
  return target.href;
}

function consentSessionUser(req: Request) {
  const { userId, sessionId } = getAuth(req);
  const origin = getTrustedRequestOrigin(req);
  if (!userId || !sessionId || !origin) return null;
  return isSameTrustedOrigin(req.get('origin'), origin) ? userId : null;
}

function validConsentRequest(req: Request, userId: string) {
  const consent = getConsentCookie(req);
  if (!consent || consent.userId !== userId) return null;
  const nonce = typeof req.body?.nonce === 'string' ? req.body.nonce : '';
  if (!constantTimeMatches(consent.nonce, nonce)) return null;
  const decision: unknown = req.body?.decision;
  if (decision !== 'approve' && decision !== 'deny') return null;
  return { consent, decision: decision as 'approve' | 'deny' };
}

router.post('/mcp/consent', async (req, res): Promise<void> => {
  res.set('Cache-Control', 'no-store');
  const userId = consentSessionUser(req);
  if (!userId) {
    res.status(403).send('A signed-in, same-origin Glyph session is required.');
    return;
  }
  const validated = validConsentRequest(req, userId);
  if (!validated) {
    res.status(400).send('This authorization request expired or is invalid.');
    return;
  }
  const { consent, decision } = validated;

  res.clearCookie(MCP_CONSENT_COOKIE, {
    httpOnly: true,
    secure:
      process.env.NODE_ENV === 'production' || !!process.env.REPLIT_DEV_DOMAIN,
    sameSite: 'lax',
    path: '/api/mcp',
  });
  if (decision === 'deny') {
    res.redirect(
      303,
      redirectWithConsentResult(consent.redirectUri, decision, consent.state),
    );
    return;
  }

  const code = await createAuthorizationCode(
    consent.id,
    userId,
    consent.clientId,
    consent.redirectUri,
    consent.challenge,
    consent.resource,
    consent.scopes,
  );
  if (!code) {
    res.status(400).send('This authorization request has already been used.');
    return;
  }
  res.redirect(
    303,
    redirectWithConsentResult(
      consent.redirectUri,
      decision,
      consent.state,
      code,
    ),
  );
});

const authenticateMcp = requireBearerAuth({
  verifier: glyphMcpOAuthProvider,
  requiredScopes: [MCP_SCOPE],
  resourceMetadataUrl: protectedResourceMetadataUrl,
  expectedResource: MCP_RESOURCE_URL,
});

function acceptMcpRequest(req: Request, res: Response, userId: string) {
  const protocolRequest =
    req.body?.jsonrpc === '2.0' &&
    !Array.isArray(req.body) &&
    PROTOCOL_METHODS.has(req.body?.method);
  const limiter = protocolRequest ? protocolRequestsByUser : requestsByUser;
  if (!limiter.take(userId)) {
    req.log.warn(
      {
        outcome: 'mcp_rate_limited',
        budget: protocolRequest ? 'protocol' : 'tools',
      },
      'MCP account request budget exceeded',
    );
    res
      .status(429)
      .set('Retry-After', '60')
      .json({
        jsonrpc: '2.0',
        id:
          typeof req.body?.id === 'string' || typeof req.body?.id === 'number'
            ? req.body.id
            : null,
        error: {
          code: -32000,
          message:
            'MCP request limit reached. Wait 60 seconds before retrying; reconnecting will not reset the account limit.',
          data: { retryAfterSeconds: 60 },
        },
      });
    return false;
  }
  return true;
}

async function handleMcp(req: Request, res: Response): Promise<void> {
  res.set('Cache-Control', 'no-store');
  const userId = req.auth?.extra?.userId;
  if (typeof userId !== 'string' || !userId) {
    res.status(403).json({ error: 'The Glyph account binding is missing.' });
    return;
  }
  if (getTrustedRequestOrigin(req) !== MCP_PUBLIC_ORIGIN) {
    res
      .status(401)
      .set(
        'WWW-Authenticate',
        `Bearer resource_metadata="${protectedResourceMetadataUrl}"`,
      )
      .json({ error: 'This token is bound to another resource origin.' });
    return;
  }
  if (!acceptMcpRequest(req, res, userId)) return;
  const server = new McpServer(
    {
      name: 'Glyph',
      version: '1.0.0',
    },
    { maxToolInputElements: MAX_TOOL_INPUT_ELEMENTS },
  );
  registerGlyphMcpTools(server, userId, {
    clientId: req.auth?.clientId,
    scopes: req.auth?.scopes,
    activity: hasActivityReadScope(req),
    individualDrafts: hasSequenceDraftScope(req),
    sequenceEnrollments: hasSequenceEnrollmentReadScope(req),
    companyResearch: hasCompanyResearchScope(req),
  });
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });
  let timeout: NodeJS.Timeout | undefined;
  try {
    await server.connect(transport);
    await Promise.race([
      transport.handleRequest(req, res, req.body),
      new Promise<never>((_, reject) => {
        timeout = setTimeout(
          () => reject(new Error('MCP request deadline exceeded')),
          REQUEST_TIMEOUT_MS,
        );
      }),
    ]);
  } catch {
    if (!res.headersSent) {
      res.status(504).json({ error: 'The MCP request timed out.' });
    }
  } finally {
    if (timeout) clearTimeout(timeout);
    await transport.close().catch(() => undefined);
    await server.close().catch(() => undefined);
  }
}

// Stateless MCP has no session to terminate. Explicitly refuse DELETE without
// handing it to any tool or data service; revocation retains grant records.
router.post('/mcp', authenticateMcp, handleMcp);
// Glyph offers request/response tools only; it never initiates server messages.
// Rejecting optional SSE GET avoids holding an Autoscale request open for the
// full transport deadline without removing any supported read operation.
router.get('/mcp', authenticateMcp, (_req, res) => {
  res
    .status(405)
    .set({
      Allow: 'POST',
      'Cache-Control': 'no-store',
    })
    .json({ error: 'Glyph MCP does not provide a server event stream.' });
});
router.delete('/mcp', authenticateMcp, (_req, res) => {
  res
    .status(405)
    .set({
      Allow: 'POST',
      'Cache-Control': 'no-store',
    })
    .json({ error: 'Deletion is not supported by Glyph MCP.' });
});

export default router;
