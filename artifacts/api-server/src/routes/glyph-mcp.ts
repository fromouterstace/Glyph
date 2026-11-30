import { timingSafeEqual } from 'node:crypto';
import { Router } from 'express';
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
} from '../lib/mcp-oauth';
import { registerGlyphMcpTools } from '../lib/mcp-tools';
import {
  getTrustedRequestOrigin,
  isSameTrustedOrigin,
} from '../middlewares/clerkProxyMiddleware';
import { BoundedWindowRateLimit } from '../lib/mcp-rate-limit';

const router = Router();
const REQUEST_BUDGET = 60;
const WINDOW_MS = 60_000;
const MAX_RATE_KEYS = 5_000;
const REQUEST_TIMEOUT_MS = 15_000;
const requestsByUser = new BoundedWindowRateLimit(
  REQUEST_BUDGET,
  WINDOW_MS,
  MAX_RATE_KEYS,
);
const protectedResourceMetadataUrl =
  getOAuthProtectedResourceMetadataUrl(MCP_RESOURCE_URL);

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

router.post('/mcp/consent', async (req, res): Promise<void> => {
  res.set('Cache-Control', 'no-store');
  const { userId, sessionId } = getAuth(req);
  const origin = getTrustedRequestOrigin(req);
  if (
    !userId ||
    !sessionId ||
    !origin ||
    !isSameTrustedOrigin(req.get('origin'), origin)
  ) {
    res.status(403).send('A signed-in, same-origin Glyph session is required.');
    return;
  }
  const consent = getConsentCookie(req);
  const nonce = typeof req.body?.nonce === 'string' ? req.body.nonce : '';
  const decision = req.body?.decision;
  if (
    !consent ||
    consent.userId !== userId ||
    !constantTimeMatches(consent.nonce, nonce) ||
    (decision !== 'approve' && decision !== 'deny')
  ) {
    res.status(400).send('This authorization request expired or is invalid.');
    return;
  }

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

router.all(
  '/mcp',
  requireBearerAuth({
    verifier: glyphMcpOAuthProvider,
    requiredScopes: [MCP_SCOPE],
    resourceMetadataUrl: protectedResourceMetadataUrl,
  }),
  async (req, res): Promise<void> => {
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
    if (!requestsByUser.take(userId)) {
      res
        .status(429)
        .set('Retry-After', '60')
        .json({ error: 'MCP request limit reached. Try again shortly.' });
      return;
    }

    const server = new McpServer({
      name: 'Glyph',
      version: '1.0.0',
    });
    registerGlyphMcpTools(server, userId);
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
  },
);

export default router;
