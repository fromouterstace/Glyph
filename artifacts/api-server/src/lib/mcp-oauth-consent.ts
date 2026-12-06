import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Request, Response } from 'express';
import {
  CONSENT_TTL_SECONDS,
  MCP_ACTIVITY_SCOPE,
  MCP_CONSENT_COOKIE,
  MCP_RESOURCE_URL,
  MCP_SCOPE,
  MCP_SEQUENCE_DRAFT_SCOPE,
  MCP_SEQUENCE_ENROLLMENTS_READ_SCOPE,
  MCP_COMPANY_RESEARCH_SCOPE,
  MCP_SUPPORTED_SCOPES,
} from './mcp-oauth-config';
import { isAllowedMcpRedirectUri } from './mcp-oauth-policy';

const signingKey = process.env.SESSION_SECRET;
if (!signingKey)
  throw new Error('Glyph MCP consent signing is not configured.');

export type ConsentState = {
  id: string;
  nonce: string;
  userId: string;
  clientId: string;
  clientName: string;
  redirectUri: string;
  state?: string;
  challenge: string;
  resource: string;
  scopes: string[];
  expiresAt: number;
};

function encodeConsent(value: ConsentState) {
  const payload = Buffer.from(JSON.stringify(value)).toString('base64url');
  const signature = createHmac('sha256', signingKey!)
    .update(payload)
    .digest('base64url');
  return `${payload}.${signature}`;
}

function validConsentIdentity(parsed: ConsentState) {
  return (
    [
      parsed.id,
      parsed.nonce,
      parsed.userId,
      parsed.clientId,
      parsed.clientName,
      parsed.redirectUri,
      parsed.challenge,
    ].every((value) => typeof value === 'string' && value.length > 0) &&
    parsed.clientName.length <= 120
  );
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
  const escapedClientName = escapeHtml(state.clientName);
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
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Connect ${escapedClientName} to Glyph</title></head>
<body style="font:16px system-ui,sans-serif;max-width:38rem;margin:4rem auto;padding:0 1rem;color:#152238">
<main><h1>Connect ${escapedClientName} to Glyph</h1>
<p>Allow ${escapedClientName} to read shared Glyph business records, sequences, and Library documents, plus your own opportunities.</p>
<p>Scopes requested: ${state.scopes.map((scope) => `<code>${escapeHtml(scope)}</code>`).join(', ')}.</p>
${state.scopes.includes(MCP_ACTIVITY_SCOPE) ? '<p>This client can also read activity metadata from your own sent messages (including approximate opens and clicks) and your confirmed meeting times. It cannot read message content or clicked links.</p>' : ''}
${state.scopes.includes(MCP_SEQUENCE_ENROLLMENTS_READ_SCOPE) ? '<p>This client can read names, email addresses, and enrollment status for people enrolled in shared sequences. It cannot read personalized message copy, sender mailbox details, or provider diagnostics.</p>' : ''}
${state.scopes.includes(MCP_SEQUENCE_DRAFT_SCOPE) ? '<p>This client can stage private, personalized Salesforce Lead sequence drafts and request a batch-complete review notification. Only the designated reviewer can approve them in Glyph. This permission cannot approve, enroll, send sequence emails, change the sender, or delete anything.</p>' : ''}
${state.scopes.includes(MCP_COMPANY_RESEARCH_SCOPE) ? '<p>This client can enable company research, discover and claim jobs for your account, and save ad-library links and website technology findings. Completed findings are shared with signed-in Glyph users. Existing company fields, contacts and Salesforce records are not changed. This permission cannot send, enroll or delete. The authorized client performs the external research; Glyph only queues and stores it.</p>' : ''}
<p>This client cannot send outreach email, enroll recipients, change CRM data, book meetings, access your Gmail mailbox or read credentials.</p>
<p>Redirecting to: <strong>${escapedHost}</strong></p>
${localRedirect ? '<p role="note">After approval, this browser redirects to a local callback on this device. Keep ' + escapedClientName + ' running so it can receive the authorization response and finish connecting.</p>' : ''}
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
