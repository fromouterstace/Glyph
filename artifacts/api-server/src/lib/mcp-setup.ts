import type { Express } from 'express';
import { getAuth } from '@clerk/express';
import { logger } from './logger';

const MCP_PATHS = [
  '/api/mcp',
  '/authorize',
  '/token',
  '/register',
  '/revoke',
  '/.well-known/oauth-authorization-server',
  '/.well-known/oauth-protected-resource',
];

export async function installGlyphMcp(app: Express) {
  const originConfigured = Boolean(
    process.env.GLYPH_MCP_PUBLIC_ORIGIN ||
    process.env.GLYPH_GMAIL_OAUTH_ORIGIN ||
    (process.env.NODE_ENV !== 'production' && process.env.REPLIT_DEV_DOMAIN),
  );
  if (!originConfigured || !process.env.SESSION_SECRET) {
    logger.warn(
      'MCP is unavailable: public origin or consent signing is not configured',
    );
    app.use(MCP_PATHS, (_req, res) => {
      res.status(503).set('Cache-Control', 'no-store').json({
        error: 'Glyph MCP is not configured. Contact the app administrator.',
      });
    });
    return;
  }

  const { mcpAuthRouter, mcpAuthMetadataRouter, createOAuthMetadata } =
    await import('@modelcontextprotocol/sdk/server/auth/router.js');
  const {
    glyphMcpOAuthProvider,
    MCP_PUBLIC_ORIGIN,
    MCP_RESOURCE_URL,
    MCP_SUPPORTED_SCOPES,
  } = await import('./mcp-oauth');
  const { default: router } = await import('../routes/glyph-mcp');

  app.use(
    ['/authorize', '/token', '/register', '/revoke'],
    (req, _res, next) => {
      // A count only, never addresses: confirms how many proxies precede Glyph.
      const forwarded = req.get('x-forwarded-for');
      req.log.info(
        { forwardedEntries: forwarded ? forwarded.split(',').length : 0 },
        'OAuth proxy chain',
      );
      next();
    },
  );
  app.use('/authorize', (req, res, next) => {
    if (req.method !== 'GET') return next();
    if (req.originalUrl.length > 5_000) {
      res.status(400).send('Authorization request is too large.');
      return;
    }
    const { userId, sessionId } = getAuth(req);
    if (!userId || !sessionId) {
      res.redirect(
        302,
        `/sign-in?redirect_url=${encodeURIComponent(req.originalUrl)}`,
      );
      return;
    }
    res.locals.mcpOAuthUserId = userId;
    next();
  });
  const options = {
    provider: glyphMcpOAuthProvider,
    issuerUrl: new URL(MCP_PUBLIC_ORIGIN),
    resourceServerUrl: MCP_RESOURCE_URL,
    scopesSupported: [...MCP_SUPPORTED_SCOPES],
    resourceName: 'Glyph',
  };
  // The SDK's defaults advertise confidential clients too. Glyph registers
  // only public PKCE clients, including for revocation; advertise the truth.
  app.use(
    mcpAuthMetadataRouter({
      ...options,
      oauthMetadata: {
        ...createOAuthMetadata(options),
        token_endpoint_auth_methods_supported: ['none'],
        revocation_endpoint_auth_methods_supported: ['none'],
      },
    }),
  );
  app.use(mcpAuthRouter(options));
  app.use('/api', router);
}
