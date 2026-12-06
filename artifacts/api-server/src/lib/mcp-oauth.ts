import {
  createHmac,
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';
import { and, eq, gt, isNull, or } from 'drizzle-orm';
import type { Request, Response } from 'express';
import type {
  OAuthClientInformationFull,
  OAuthTokenRevocationRequest,
} from '@modelcontextprotocol/sdk/shared/auth.js';
import type { AuthInfo } from '@modelcontextprotocol/sdk/server/auth/types.js';
import type { OAuthServerProvider } from '@modelcontextprotocol/sdk/server/auth/provider.js';
import {
  AccessDeniedError,
  InvalidClientMetadataError,
  InvalidGrantError,
  InvalidRequestError,
  InvalidScopeError,
  InvalidTargetError,
  InvalidTokenError,
} from '@modelcontextprotocol/sdk/server/auth/errors.js';
import {
  db,
  glyphMcpAuthorizationCodes,
  glyphMcpClients,
  glyphMcpTokens,
} from '@workspace/db';
import {
  isAllowedMcpRedirectUri,
  mcpRedirectUriMatches,
} from './mcp-oauth-policy';

export const MCP_SCOPE = 'glyph:read';
export const MCP_ACTIVITY_SCOPE = 'glyph:activity:read';
export const MCP_SEQUENCE_DRAFT_SCOPE = 'glyph:sequence:draft';
export const MCP_SEQUENCE_ENROLLMENTS_READ_SCOPE =
  'glyph:sequence:enrollments:read';
export const MCP_COMPANY_RESEARCH_SCOPE = 'glyph:company:research';
export const MCP_SUPPORTED_SCOPES = [
  MCP_SCOPE,
  MCP_ACTIVITY_SCOPE,
  MCP_SEQUENCE_DRAFT_SCOPE,
  MCP_SEQUENCE_ENROLLMENTS_READ_SCOPE,
  MCP_COMPANY_RESEARCH_SCOPE,
] as const;
export const MCP_CONSENT_COOKIE = 'glyph_mcp_consent';
const CODE_TTL_MS = 5 * 60_000;
const ACCESS_TTL_SECONDS = 15 * 60;
const REFRESH_TTL_MS = 30 * 24 * 60 * 60_000;
const CONSENT_TTL_SECONDS = 10 * 60;
const AUTHORIZATION_RETURN_PATH = '/authorize';

function getPublicOrigin() {
  const configured =
    process.env.GLYPH_MCP_PUBLIC_ORIGIN ??
    (process.env.NODE_ENV === 'production'
      ? process.env.GLYPH_GMAIL_OAUTH_ORIGIN
      : process.env.REPLIT_DEV_DOMAIN
        ? `https://${process.env.REPLIT_DEV_DOMAIN}`
        : process.env.GLYPH_GMAIL_OAUTH_ORIGIN);
  if (!configured)
    throw new Error('Glyph MCP public origin is not configured.');
  const url = new URL(configured);
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error('Glyph MCP public origin must be a trusted HTTPS origin.');
  }
  return url.origin;
}

export const MCP_PUBLIC_ORIGIN = getPublicOrigin();
export const MCP_RESOURCE_URL = new URL('/api/mcp', MCP_PUBLIC_ORIGIN);
const signingKey = process.env.SESSION_SECRET;
if (!signingKey)
  throw new Error('Glyph MCP consent signing is not configured.');

export function hashOpaqueToken(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

function newOpaqueToken(bytes = 32) {
  return randomBytes(bytes).toString('base64url');
}

function normalizeClient(
  clientId: string,
  clientName: string,
  redirectUris: string[],
  createdAt: Date,
): OAuthClientInformationFull {
  return {
    client_id: clientId,
    client_id_issued_at: Math.floor(createdAt.getTime() / 1000),
    client_name: clientName,
    redirect_uris: redirectUris,
    token_endpoint_auth_method: 'none',
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
  };
}

function encodeConsent(value: ConsentState) {
  const payload = Buffer.from(JSON.stringify(value)).toString('base64url');
  const signature = createHmac('sha256', signingKey!)
    .update(payload)
    .digest('base64url');
  return `${payload}.${signature}`;
}

type ConsentState = {
  id: string;
  nonce: string;
  userId: string;
  clientId: string;
  redirectUri: string;
  state?: string;
  challenge: string;
  resource: string;
  scopes: string[];
  expiresAt: number;
};

function validConsentIdentity(parsed: ConsentState) {
  return [
    parsed.id,
    parsed.nonce,
    parsed.userId,
    parsed.clientId,
    parsed.redirectUri,
    parsed.challenge,
  ].every((value) => typeof value === 'string' && value.length > 0);
}

function validConsentScopeAndLifetime(parsed: ConsentState) {
  return (
    parsed.resource === MCP_RESOURCE_URL.href &&
    Array.isArray(parsed.scopes) &&
    parsed.scopes.length >= 1 &&
    parsed.scopes.length <= MCP_SUPPORTED_SCOPES.length &&
    new Set(parsed.scopes).size === parsed.scopes.length &&
    parsed.scopes.includes(MCP_SCOPE) &&
    parsed.scopes.every((scope) =>
      MCP_SUPPORTED_SCOPES.includes(
        scope as (typeof MCP_SUPPORTED_SCOPES)[number],
      ),
    ) &&
    Number.isSafeInteger(parsed.expiresAt) &&
    parsed.expiresAt > Date.now() &&
    parsed.expiresAt <= Date.now() + CONSENT_TTL_SECONDS * 1000
  );
}

function validConsentState(parsed: ConsentState) {
  if (!parsed || typeof parsed !== 'object') return false;
  const validState =
    parsed.state === undefined ||
    (typeof parsed.state === 'string' && parsed.state.length <= 1024);
  return (
    validConsentIdentity(parsed) &&
    validConsentScopeAndLifetime(parsed) &&
    isAllowedMcpRedirectUri(parsed.redirectUri) &&
    validState
  );
}

export function decodeConsent(value: string | undefined): ConsentState | null {
  if (!value || value.length > 4096) return null;
  const [payload, signature, ...extra] = value.split('.');
  if (!payload || !signature || extra.length) return null;
  const expected = createHmac('sha256', signingKey!).update(payload).digest();
  let actual: Buffer;
  try {
    actual = Buffer.from(signature, 'base64url');
  } catch {
    return null;
  }
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected))
    return null;
  try {
    const parsed = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf8'),
    ) as ConsentState;
    return validConsentState(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function getConsentCookie(req: Request) {
  const header = req.get('cookie') ?? '';
  const entry = header
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${MCP_CONSENT_COOKIE}=`));
  return decodeConsent(entry?.slice(MCP_CONSENT_COOKIE.length + 1));
}

export function renderMcpConsent(response: Response, state: ConsentState) {
  const hostname = new URL(state.redirectUri).hostname;
  const localRedirect = hostname === 'localhost' || hostname === '127.0.0.1';
  const escapedHost = escapeHtml(hostname);
  response.cookie(MCP_CONSENT_COOKIE, encodeConsent(state), {
    httpOnly: true,
    secure:
      process.env.NODE_ENV === 'production' || !!process.env.REPLIT_DEV_DOMAIN,
    sameSite: 'lax',
    path: '/api/mcp',
    maxAge: CONSENT_TTL_SECONDS * 1000,
  });
  response.status(200).type('html').set('Cache-Control', 'no-store')
    .send(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Connect Claude to Glyph</title></head>
<body style="font:16px system-ui,sans-serif;max-width:38rem;margin:4rem auto;padding:0 1rem;color:#152238">
<main><h1>Connect Claude to Glyph</h1>
<p>Allow this Claude client to read shared Glyph business records, sequences, and Library documents, plus your own opportunities.</p>
<p>Scopes requested: ${state.scopes.map((scope) => `<code>${escapeHtml(scope)}</code>`).join(', ')}.</p>
${state.scopes.includes(MCP_ACTIVITY_SCOPE) ? '<p>This client can also read activity metadata from your own sent messages (including approximate opens and clicks) and your confirmed meeting times. It cannot read message content or clicked links.</p>' : ''}
${state.scopes.includes(MCP_SEQUENCE_ENROLLMENTS_READ_SCOPE) ? '<p>This client can read names, email addresses, and enrollment status for people enrolled in shared sequences. It cannot read personalized message copy, sender mailbox details, or provider diagnostics.</p>' : ''}
${state.scopes.includes(MCP_SEQUENCE_DRAFT_SCOPE) ? '<p>This client can stage private, personalized Salesforce Lead sequence drafts and request a batch-complete review notification. Only the designated reviewer can approve them in Glyph. This permission cannot approve, enroll, send sequence emails, change the sender, or delete anything.</p>' : ''}
${state.scopes.includes(MCP_COMPANY_RESEARCH_SCOPE) ? '<p>This client can enable company research, discover and claim jobs for your account, and save ad-library links and website technology findings. Completed findings are shared with signed-in Glyph users. Existing company fields, contacts and Salesforce records are not changed. This permission cannot send, enroll or delete. Frevana performs the external research; Glyph only queues and stores it.</p>' : ''}
<p>This client cannot send outreach email, enroll recipients, change CRM data, book meetings, access your Gmail mailbox or read credentials.</p>
<p>Redirecting to: <strong>${escapedHost}</strong></p>
${localRedirect ? '<p role="note">This local application can receive the authorization response on your device.</p>' : ''}
<form method="post" action="/api/mcp/consent">
<input type="hidden" name="nonce" value="${escapeHtml(state.nonce)}">
<button name="decision" value="approve" type="submit">Allow requested access</button>
<button name="decision" value="deny" type="submit">Cancel</button>
</form></main></body></html>`);
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    };
    return entities[character]!;
  });
}

function resourceMatches(value: URL | undefined) {
  return (
    !value ||
    (value.origin === MCP_RESOURCE_URL.origin &&
      value.pathname === MCP_RESOURCE_URL.pathname &&
      !value.search &&
      !value.hash)
  );
}

function requestedScopes(scopes: string[] | undefined) {
  const requested = scopes?.length ? scopes : [MCP_SCOPE];
  const values = [
    ...requested,
    ...[
      MCP_ACTIVITY_SCOPE,
      MCP_SEQUENCE_DRAFT_SCOPE,
      MCP_SEQUENCE_ENROLLMENTS_READ_SCOPE,
    ].filter((scope) => !requested.includes(scope)),
  ];
  if (
    values.length < 1 ||
    values.length > MCP_SUPPORTED_SCOPES.length ||
    new Set(values).size !== values.length ||
    !values.includes(MCP_SCOPE) ||
    !values.every((scope) =>
      MCP_SUPPORTED_SCOPES.includes(
        scope as (typeof MCP_SUPPORTED_SCOPES)[number],
      ),
    )
  )
    throw new InvalidScopeError(
      'Supported scopes are glyph:read, glyph:activity:read, glyph:sequence:draft, glyph:sequence:enrollments:read and glyph:company:research.',
    );
  return values;
}

function clientIsSafe(
  client: Pick<OAuthClientInformationFull, 'redirect_uris'>,
) {
  return (
    client.redirect_uris.length > 0 &&
    client.redirect_uris.length <= 8 &&
    client.redirect_uris.every(isAllowedMcpRedirectUri)
  );
}

function validClientProtocol(
  client: Omit<OAuthClientInformationFull, 'client_id'>,
) {
  if (client.token_endpoint_auth_method !== 'none' || client.client_secret)
    return false;
  const grants = client.grant_types ?? [];
  const responses = client.response_types ?? [];
  const scopes = client.scope?.split(/\s+/) ?? [];
  return (
    grants.every((grant) =>
      ['authorization_code', 'refresh_token'].includes(grant),
    ) &&
    responses.every((response) => response === 'code') &&
    scopes.every((scope) =>
      MCP_SUPPORTED_SCOPES.includes(
        scope as (typeof MCP_SUPPORTED_SCOPES)[number],
      ),
    )
  );
}

export const glyphMcpOAuthProvider: OAuthServerProvider = {
  clientsStore: {
    async getClient(clientId) {
      const [row] = await db
        .select()
        .from(glyphMcpClients)
        .where(eq(glyphMcpClients.clientId, clientId))
        .limit(1);
      return row
        ? normalizeClient(
            row.clientId,
            row.clientName,
            row.redirectUris,
            row.createdAt,
          )
        : undefined;
    },
    async registerClient(client) {
      if (!clientIsSafe(client) || !validClientProtocol(client)) {
        throw new InvalidClientMetadataError(
          'Only public clients with Claude or loopback redirect URLs are supported.',
        );
      }
      const clientId = newOpaqueToken(32);
      const createdAt = new Date();
      const clientName = (client.client_name ?? 'Claude MCP client')
        .trim()
        .slice(0, 120);
      const redirectUris = client.redirect_uris.map(String);
      await db.insert(glyphMcpClients).values({
        clientId,
        clientName: clientName || 'Claude MCP client',
        redirectUris,
        createdAt,
      });
      return normalizeClient(
        clientId,
        clientName || 'Claude MCP client',
        redirectUris,
        createdAt,
      );
    },
  },
  async authorize(client, params, response) {
    const userId = response.locals.mcpOAuthUserId;
    if (typeof userId !== 'string' || !userId)
      throw new AccessDeniedError('Sign in to Glyph before granting access.');
    if (
      !clientIsSafe(client) ||
      !client.redirect_uris.some((uri) =>
        mcpRedirectUriMatches(params.redirectUri, uri),
      )
    ) {
      throw new InvalidRequestError('The client redirect URL is not allowed.');
    }
    if (!resourceMatches(params.resource))
      throw new InvalidTargetError(
        'This authorization request targets another resource.',
      );
    const scopes = requestedScopes(params.scopes);
    if (params.state && params.state.length > 1024)
      throw new InvalidRequestError('Authorization state is too long.');

    renderMcpConsent(response, {
      id: randomUUID(),
      nonce: newOpaqueToken(18),
      userId,
      clientId: client.client_id,
      redirectUri: params.redirectUri,
      state: params.state,
      challenge: params.codeChallenge,
      resource: MCP_RESOURCE_URL.href,
      scopes,
      expiresAt: Date.now() + CONSENT_TTL_SECONDS * 1000,
    });
  },
  async challengeForAuthorizationCode(client, authorizationCode) {
    const [row] = await db
      .select({ challenge: glyphMcpAuthorizationCodes.codeChallenge })
      .from(glyphMcpAuthorizationCodes)
      .where(
        and(
          eq(
            glyphMcpAuthorizationCodes.codeHash,
            hashOpaqueToken(authorizationCode),
          ),
          eq(glyphMcpAuthorizationCodes.clientId, client.client_id),
          gt(glyphMcpAuthorizationCodes.expiresAt, new Date()),
          isNull(glyphMcpAuthorizationCodes.usedAt),
        ),
      )
      .limit(1);
    if (!row) throw new InvalidGrantError('The authorization code is invalid.');
    return row.challenge;
  },
  async exchangeAuthorizationCode(
    client,
    authorizationCode,
    _codeVerifier,
    redirectUri,
    resource,
  ) {
    if (!resourceMatches(resource))
      throw new InvalidGrantError(
        'The authorization code targets another resource.',
      );
    const now = new Date();
    const accessToken = newOpaqueToken();
    const refreshToken = newOpaqueToken(48);
    const expiresAt = new Date(now.getTime() + ACCESS_TTL_SECONDS * 1000);
    const refreshExpiresAt = new Date(now.getTime() + REFRESH_TTL_MS);
    const result = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(glyphMcpAuthorizationCodes)
        .where(
          and(
            eq(
              glyphMcpAuthorizationCodes.codeHash,
              hashOpaqueToken(authorizationCode),
            ),
            eq(glyphMcpAuthorizationCodes.clientId, client.client_id),
            gt(glyphMcpAuthorizationCodes.expiresAt, now),
            isNull(glyphMcpAuthorizationCodes.usedAt),
          ),
        )
        .limit(1);
      if (
        !existing ||
        !redirectUri ||
        !mcpRedirectUriMatches(redirectUri, existing.redirectUri) ||
        (resource && resource.href !== existing.resource)
      ) {
        throw new InvalidGrantError('The authorization grant is invalid.');
      }
      const [claimed] = await tx
        .update(glyphMcpAuthorizationCodes)
        .set({ usedAt: now })
        .where(
          and(
            eq(glyphMcpAuthorizationCodes.codeHash, existing.codeHash),
            isNull(glyphMcpAuthorizationCodes.usedAt),
            gt(glyphMcpAuthorizationCodes.expiresAt, now),
          ),
        )
        .returning();
      if (!claimed)
        throw new InvalidGrantError('The authorization code was used.');
      await tx.insert(glyphMcpTokens).values({
        id: randomUUID(),
        clientId: client.client_id,
        ownerId: claimed.ownerId,
        accessTokenHash: hashOpaqueToken(accessToken),
        refreshTokenHash: hashOpaqueToken(refreshToken),
        resource: claimed.resource,
        scopes: claimed.scopes,
        expiresAt,
        refreshExpiresAt,
        createdAt: now,
        updatedAt: now,
      });
      return claimed;
    });
    return {
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: ACCESS_TTL_SECONDS,
      refresh_token: refreshToken,
      scope: result.scopes.join(' '),
    };
  },
  async exchangeRefreshToken(client, refreshToken, scopes, resource) {
    if (!resourceMatches(resource))
      throw new InvalidGrantError(
        'The refresh token targets another resource.',
      );
    const now = new Date();
    const newAccessToken = newOpaqueToken();
    const newRefreshToken = newOpaqueToken(48);
    const expiresAt = new Date(now.getTime() + ACCESS_TTL_SECONDS * 1000);
    const refreshExpiresAt = new Date(now.getTime() + REFRESH_TTL_MS);
    const tokenHash = hashOpaqueToken(refreshToken);
    const [existing] = await db
      .select({
        scopes: glyphMcpTokens.scopes,
        resource: glyphMcpTokens.resource,
      })
      .from(glyphMcpTokens)
      .where(
        and(
          eq(glyphMcpTokens.refreshTokenHash, tokenHash),
          eq(glyphMcpTokens.clientId, client.client_id),
          gt(glyphMcpTokens.refreshExpiresAt, now),
          isNull(glyphMcpTokens.revokedAt),
        ),
      )
      .limit(1);
    if (!existing) throw new InvalidGrantError('The refresh token is invalid.');
    const nextScopes = scopes?.length ? scopes : existing.scopes;
    if (
      nextScopes.length !== existing.scopes.length ||
      nextScopes.some((scope) => !existing.scopes.includes(scope))
    ) {
      throw new InvalidScopeError('The requested scope exceeds the grant.');
    }
    const result = await db
      .update(glyphMcpTokens)
      .set({
        accessTokenHash: hashOpaqueToken(newAccessToken),
        refreshTokenHash: hashOpaqueToken(newRefreshToken),
        expiresAt,
        refreshExpiresAt,
        updatedAt: now,
      })
      .where(
        and(
          eq(glyphMcpTokens.refreshTokenHash, tokenHash),
          eq(glyphMcpTokens.clientId, client.client_id),
          gt(glyphMcpTokens.refreshExpiresAt, now),
          isNull(glyphMcpTokens.revokedAt),
        ),
      )
      .returning({ scopes: glyphMcpTokens.scopes });
    const row = result[0];
    if (!row) throw new InvalidGrantError('The refresh token is invalid.');
    return {
      access_token: newAccessToken,
      token_type: 'Bearer',
      expires_in: ACCESS_TTL_SECONDS,
      refresh_token: newRefreshToken,
      scope: row.scopes.join(' '),
    };
  },
  async verifyAccessToken(token): Promise<AuthInfo> {
    const [row] = await db
      .select()
      .from(glyphMcpTokens)
      .where(
        and(
          eq(glyphMcpTokens.accessTokenHash, hashOpaqueToken(token)),
          gt(glyphMcpTokens.expiresAt, new Date()),
          isNull(glyphMcpTokens.revokedAt),
        ),
      )
      .limit(1);
    if (!row) throw new InvalidTokenError('The access token is invalid.');
    return {
      token,
      clientId: row.clientId,
      scopes: row.scopes,
      expiresAt: Math.floor(row.expiresAt.getTime() / 1000),
      resource: new URL(row.resource),
      extra: { userId: row.ownerId },
    };
  },
  async revokeToken(client, request: OAuthTokenRevocationRequest) {
    const tokenHash = hashOpaqueToken(request.token);
    await db
      .update(glyphMcpTokens)
      .set({ revokedAt: new Date(), updatedAt: new Date() })
      .where(
        and(
          eq(glyphMcpTokens.clientId, client.client_id),
          isNull(glyphMcpTokens.revokedAt),
          // Match either bearer type without retaining either raw token.
          // Unique indexes keep this lookup bounded.
          request.token_type_hint === 'access_token'
            ? eq(glyphMcpTokens.accessTokenHash, tokenHash)
            : request.token_type_hint === 'refresh_token'
              ? eq(glyphMcpTokens.refreshTokenHash, tokenHash)
              : or(
                  eq(glyphMcpTokens.accessTokenHash, tokenHash),
                  eq(glyphMcpTokens.refreshTokenHash, tokenHash),
                ),
        ),
      );
  },
};

export function createAuthorizationCode(
  consentId: string,
  userId: string,
  clientId: string,
  redirectUri: string,
  challenge: string,
  resource: string,
  scopes: string[],
) {
  const code = newOpaqueToken();
  const now = new Date();
  return db
    .insert(glyphMcpAuthorizationCodes)
    .values({
      codeHash: hashOpaqueToken(code),
      consentId,
      clientId,
      ownerId: userId,
      redirectUri,
      codeChallenge: challenge,
      resource,
      scopes,
      expiresAt: new Date(now.getTime() + CODE_TTL_MS),
      createdAt: now,
    })
    .onConflictDoNothing({ target: glyphMcpAuthorizationCodes.consentId })
    .returning({ codeHash: glyphMcpAuthorizationCodes.codeHash })
    .then((inserted) => (inserted.length ? code : null));
}

export function consentStateFromLocals(res: Response) {
  const userId = res.locals.mcpOAuthUserId;
  return typeof userId === 'string' ? userId : null;
}

export function authorizationReturnPath() {
  return AUTHORIZATION_RETURN_PATH;
}
