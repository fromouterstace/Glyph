import { randomUUID } from 'node:crypto';
import { and, eq, gt, isNull, or } from 'drizzle-orm';
import type { Response } from 'express';
import type { OAuthTokenRevocationRequest } from '@modelcontextprotocol/sdk/shared/auth.js';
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
import { mcpRedirectUriMatches } from './mcp-oauth-policy';
import {
  ACCESS_TTL_SECONDS,
  AUTHORIZATION_RETURN_PATH,
  CODE_TTL_MS,
  CONSENT_TTL_SECONDS,
  clientIsSafe,
  hashOpaqueToken,
  isFrevanaMcpClient,
  MCP_RESOURCE_URL,
  newOpaqueToken,
  normalizeClient,
  REFRESH_TTL_MS,
  requestedScopes,
  resourceMatches,
  validClientProtocol,
} from './mcp-oauth-config';
import { renderMcpConsent } from './mcp-oauth-consent';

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
      const clientName = (client.client_name ?? 'MCP client')
        .trim()
        .slice(0, 120);
      const redirectUris = client.redirect_uris.map(String);
      await db.insert(glyphMcpClients).values({
        clientId,
        clientName: clientName || 'MCP client',
        redirectUris,
        createdAt,
      });
      return normalizeClient(
        clientId,
        clientName || 'MCP client',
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
    const scopes = requestedScopes(
      params.scopes,
      isFrevanaMcpClient(client, params.redirectUri),
    );
    if (params.state && params.state.length > 1024)
      throw new InvalidRequestError('Authorization state is too long.');

    renderMcpConsent(response, {
      id: randomUUID(),
      nonce: newOpaqueToken(18),
      userId,
      clientId: client.client_id,
      clientName: client.client_name ?? 'MCP client',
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
