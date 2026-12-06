import { createHash, randomBytes } from 'node:crypto';
import type { OAuthClientInformationFull } from '@modelcontextprotocol/sdk/shared/auth.js';
import { InvalidScopeError } from '@modelcontextprotocol/sdk/server/auth/errors.js';
import { isAllowedMcpRedirectUri } from './mcp-oauth-policy';

export const MCP_SCOPE = 'glyph:read';
export const MCP_ACTIVITY_SCOPE = 'glyph:activity:read';
export const MCP_SEQUENCE_DRAFT_SCOPE = 'glyph:sequence:draft';
export const MCP_SEQUENCE_ENROLLMENTS_READ_SCOPE =
  'glyph:sequence:enrollments:read';
export const MCP_COMPANY_RESEARCH_SCOPE = 'glyph:company:research';
export const MCP_FREVANA_CLIENT_NAME = 'Frevana MCP Client';
export const MCP_FREVANA_REDIRECT_URI = 'http://localhost:10222/callback';
export const MCP_SUPPORTED_SCOPES = [
  MCP_SCOPE,
  MCP_ACTIVITY_SCOPE,
  MCP_SEQUENCE_DRAFT_SCOPE,
  MCP_SEQUENCE_ENROLLMENTS_READ_SCOPE,
  MCP_COMPANY_RESEARCH_SCOPE,
] as const;
export const MCP_CONSENT_COOKIE = 'glyph_mcp_consent';

export const CODE_TTL_MS = 5 * 60_000;
export const ACCESS_TTL_SECONDS = 15 * 60;
export const REFRESH_TTL_MS = 30 * 24 * 60 * 60_000;
export const CONSENT_TTL_SECONDS = 10 * 60;
export const AUTHORIZATION_RETURN_PATH = '/authorize';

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

export function hashOpaqueToken(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

export function newOpaqueToken(bytes = 32) {
  return randomBytes(bytes).toString('base64url');
}

export function normalizeClient(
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

export function resourceMatches(value: URL | undefined) {
  return (
    !value ||
    (value.origin === MCP_RESOURCE_URL.origin &&
      value.pathname === MCP_RESOURCE_URL.pathname &&
      !value.search &&
      !value.hash)
  );
}

export function isFrevanaMcpClient(
  client: Pick<OAuthClientInformationFull, 'client_name' | 'redirect_uris'>,
  requestedRedirectUri: string,
) {
  return (
    client.client_name === MCP_FREVANA_CLIENT_NAME &&
    requestedRedirectUri === MCP_FREVANA_REDIRECT_URI &&
    client.redirect_uris.length === 1 &&
    client.redirect_uris[0] === MCP_FREVANA_REDIRECT_URI
  );
}

export function requestedScopes(
  scopes: string[] | undefined,
  includeCompanyResearchDefault = false,
) {
  const requested = scopes?.length ? scopes : [MCP_SCOPE];
  const defaultScopes = [
    MCP_ACTIVITY_SCOPE,
    MCP_SEQUENCE_DRAFT_SCOPE,
    MCP_SEQUENCE_ENROLLMENTS_READ_SCOPE,
    ...(includeCompanyResearchDefault ? [MCP_COMPANY_RESEARCH_SCOPE] : []),
  ];
  const values = [
    ...requested,
    ...defaultScopes.filter((scope) => !requested.includes(scope)),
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

export function clientIsSafe(
  client: Pick<OAuthClientInformationFull, 'redirect_uris'>,
) {
  return (
    client.redirect_uris.length > 0 &&
    client.redirect_uris.length <= 8 &&
    client.redirect_uris.every(isAllowedMcpRedirectUri)
  );
}

export function validClientProtocol(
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
