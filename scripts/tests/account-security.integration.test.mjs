import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { createHash } from 'node:crypto';
import { serviceHarness, edge } from './helpers/service-harness.mjs';

let h;
const owner = 'security_owner';
const session = {
  id: 'session_private',
  userId: owner,
  status: 'active',
  createdAt: Date.UTC(2026, 10, 1),
  lastActiveAt: Date.UTC(2026, 10, 4),
  expireAt: Date.UTC(2026, 10, 15),
  actor: null,
  latestActivity: { ipAddress: '192.0.2.12', browserName: 'Firefox' },
};
const identity = {
  id: owner,
  twoFactorEnabled: true,
  primaryEmailAddressId: 'primary_fixture',
  emailAddresses: [
    { id: 'primary_fixture', verification: { status: 'verified' } },
  ],
  lastSignInAt: session.createdAt,
};

beforeAll(async () => {
  h = await serviceHarness();
});
afterAll(async () => {
  await h?.close();
});
beforeEach(() => {
  edge.getUser.mockReset().mockResolvedValue(identity);
  edge.getSession.mockReset().mockResolvedValue(session);
  edge.getSessionList.mockReset().mockImplementation(async (params) => ({
    data: [session],
    totalCount: params.status === 'active' ? 2 : 26,
  }));
  edge.revokeSession
    .mockReset()
    .mockResolvedValue({ ...session, status: 'revoked' });
});

const revocationBody = {
  sessionFingerprint: createHash('sha256').update(session.id).digest('hex'),
  offset: 25,
};
const revoke = (options = {}) =>
  h.request('/security/sessions/revoke', {
    user: owner,
    session: 'another-current-session',
    method: 'POST',
    body: revocationBody,
    ...options,
  });

test('session revocation rejects anonymous, sessionless, cross-origin and malformed requests without provider calls', async () => {
  for (const [options, status] of [
    [{ user: null }, 401],
    [{ session: null }, 401],
    [{ headers: { origin: 'https://untrusted.example' } }, 403],
    [{ headers: { origin: '' } }, 403],
    [{ body: { ...revocationBody, sessionFingerprint: session.id } }, 400],
    [{ body: { ...revocationBody, offset: -1 } }, 400],
  ]) {
    expect((await revoke(options)).status).toBe(status);
  }
  expect(edge.getSessionList).not.toHaveBeenCalled();
  expect(edge.revokeSession).not.toHaveBeenCalled();
});

test('session revocation resolves an opaque reference only in the authenticated owner history and confirms provider revocation', async () => {
  const response = await revoke({
    body: { ...revocationBody, userId: 'foreign_owner' },
  });
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(await response.json()).toEqual({ ok: true });
  expect(edge.getSessionList).toHaveBeenCalledExactlyOnceWith({
    userId: owner,
    offset: 25,
    limit: 100,
  });
  expect(edge.getSession).toHaveBeenCalledExactlyOnceWith(session.id);
  expect(edge.revokeSession).toHaveBeenCalledExactlyOnceWith(session.id);
});

test('revocation rejects another owner, shifted pages, and stale provider ownership', async () => {
  edge.getSessionList.mockResolvedValueOnce({
    data: [{ ...session, userId: 'foreign_owner' }],
  });
  expect((await revoke()).status).toBe(404);
  edge.getSessionList.mockResolvedValueOnce({ data: [] });
  expect((await revoke()).status).toBe(404);
  edge.getSession.mockResolvedValueOnce({
    ...session,
    userId: 'foreign_owner',
  });
  expect((await revoke()).status).toBe(404);
  expect(edge.revokeSession).not.toHaveBeenCalled();
});

test('revocation rejects current and already-ended sessions', async () => {
  expect((await revoke({ session: session.id })).status).toBe(403);
  edge.getSession.mockResolvedValueOnce({ ...session, status: 'ended' });
  expect((await revoke()).status).toBe(409);
  expect(edge.revokeSession).not.toHaveBeenCalled();
});

test('provider revocation failures are sanitized and never automatically retried', async () => {
  edge.revokeSession.mockRejectedValueOnce(
    new Error('private-session-token 192.0.2.55'),
  );
  const response = await revoke();
  expect(response.status).toBe(502);
  const text = await response.text();
  expect(text).toContain('could not be confirmed');
  expect(text).not.toMatch(/private-session-token|192\.0\.2\.55/);
  expect(edge.revokeSession).toHaveBeenCalledTimes(1);
});

test('revocation does not report success without a matching revoked provider response', async () => {
  edge.revokeSession.mockResolvedValueOnce(session);
  expect((await revoke()).status).toBe(502);
});

test('security history rejects anonymous access before contacting the sign-in provider', async () => {
  const response = await h.request('/security');
  expect(response.status).toBe(401);
  expect(edge.getSessionList).not.toHaveBeenCalled();
});

test('security history uses the authenticated owner and bounded pagination, never caller identity', async () => {
  const response = await h.request(
    '/security?userId=someone_else&offset=25&limit=1',
    {
      user: owner,
      session: session.id,
      headers: { 'x-forwarded-for': '198.51.100.99' },
    },
  );
  const body = await response.json();
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(edge.getSessionList).toHaveBeenCalledWith({
    userId: owner,
    limit: 1,
    offset: 25,
  });
  expect(body).toMatchObject({
    offset: 25,
    limit: 1,
    hasMore: false,
    totalSessions: 26,
  });
  expect(body.sessions[0]).toMatchObject({
    ipAddress: '192.0.2.12',
    current: true,
  });
  expect(JSON.stringify(body)).not.toContain(session.id);
  expect(JSON.stringify(body)).not.toContain('198.51.100.99');
});

test('invalid pagination is rejected without making a provider request', async () => {
  for (const query of ['offset=-1', 'limit=101', 'offset=not-a-number']) {
    const response = await h.request(`/security?${query}`, { user: owner });
    expect(response.status).toBe(400);
  }
  expect(edge.getSessionList).not.toHaveBeenCalled();
});

test('foreign provider session records fail closed instead of exposing another account IP', async () => {
  edge.getSessionList.mockResolvedValue({
    totalCount: 1,
    data: [
      {
        ...session,
        userId: 'foreign_owner',
        latestActivity: { ipAddress: '198.51.100.31' },
      },
    ],
  });
  const response = await h.request('/security', {
    user: owner,
    session: session.id,
  });
  expect(response.status).toBe(502);
  expect(await response.text()).not.toContain('198.51.100.31');
});

test('provider failures return an explicit unknown state without serializing sensitive errors', async () => {
  edge.getSession.mockRejectedValue(
    new Error('private_provider_token 192.0.2.55'),
  );
  const response = await h.request('/security', { user: owner });
  expect(response.status).toBe(502);
  expect(await response.json()).toEqual({
    error: 'Account security details are temporarily unavailable.',
  });
});

test('stored security event counts exclude other accounts', async () => {
  await h.sql(
    `INSERT INTO glyph_system_events(id,owner_id,event_type,session_fingerprint)
     VALUES ('security-event-own',$1,'login_observed','security-own'),
            ('security-event-foreign','different_owner','admin_access_denied','security-foreign')`,
    [owner],
  );
  const response = await h.request('/security', { user: owner });
  const body = await response.json();
  expect(response.status).toBe(200);
  expect(body).toMatchObject({
    observedLoginCount: 1,
    deniedAdminCount: 0,
    activeMcpGrantCount: 0,
  });
  expect(body.checks.find((check) => check.id === 'coverage').status).toBe(
    'unavailable',
  );
});

const revokeMcp = (options = {}) =>
  h.request('/security/mcp/revoke', {
    user: owner,
    session: session.id,
    method: 'POST',
    body: { clientId: 'client_frevana' },
    ...options,
  });

test('MCP grant revocation rejects anonymous, sessionless, cross-origin and invalid requests', async () => {
  for (const [options, status] of [
    [{ user: null }, 401],
    [{ session: null }, 401],
    [{ headers: { origin: 'https://untrusted.example' } }, 403],
    [{ headers: { origin: '' } }, 403],
    [{ body: { clientId: '' } }, 400],
    [{ body: {} }, 400],
  ]) {
    expect((await revokeMcp(options)).status).toBe(status);
  }
});

test('MCP grant listing and revocation are owner-scoped, preserve other clients, and retain tombstones', async () => {
  await h.sql(
    `INSERT INTO glyph_mcp_clients(client_id,client_name,redirect_uris)
     VALUES ('mcp_frevana','Frevana MCP Client',ARRAY['http://localhost:10222/callback']),
            ('mcp_claude','Claude',ARRAY['https://claude.ai/api/mcp/auth_callback'])
     ON CONFLICT (client_id) DO NOTHING`,
  );
  await h.sql(
    `INSERT INTO glyph_mcp_tokens(id,client_id,owner_id,access_token_hash,refresh_token_hash,resource,scopes,expires_at,refresh_expires_at)
     VALUES ('tok_own_f1','mcp_frevana',$1,'ah_f1','rh_f1','https://glyph.rocks/api/mcp',ARRAY['glyph:read'],NOW()+interval '1 hour',NOW()+interval '1 day'),
            ('tok_own_f2','mcp_frevana',$1,'ah_f2','rh_f2','https://glyph.rocks/api/mcp',ARRAY['glyph:company:research'],NOW()+interval '1 hour',NOW()+interval '1 day'),
            ('tok_own_c1','mcp_claude',$1,'ah_c1','rh_c1','https://glyph.rocks/api/mcp',ARRAY['glyph:read'],NOW()+interval '1 hour',NOW()+interval '1 day'),
            ('tok_other_f1','mcp_frevana','different_owner','ah_of1','rh_of1','https://glyph.rocks/api/mcp',ARRAY['glyph:read'],NOW()+interval '1 hour',NOW()+interval '1 day')`,
    [owner],
  );
  const before = await (await h.request('/security', { user: owner })).json();
  expect(before.activeMcpGrantCount).toBe(3);
  expect(
    before.mcpClients.map((c) => [c.clientId, c.activeGrantCount]),
  ).toEqual(
    expect.arrayContaining([
      ['mcp_frevana', 2],
      ['mcp_claude', 1],
    ]),
  );
  const revoked = await revokeMcp({ body: { clientId: 'mcp_frevana' } });
  expect(revoked.status).toBe(200);
  expect(await revoked.json()).toEqual({ ok: true, revokedCount: 2 });
  expect((await revokeMcp({ body: { clientId: 'mcp_frevana' } })).status).toBe(
    409,
  );
  const after = await (await h.request('/security', { user: owner })).json();
  expect(after.activeMcpGrantCount).toBe(1);
  expect(after.mcpClients.map((c) => c.clientId)).toEqual(['mcp_claude']);
  const rows = await h.sql(
    `SELECT id, revoked_at IS NOT NULL AS revoked FROM glyph_mcp_tokens
     WHERE id IN ('tok_own_f1','tok_own_f2','tok_own_c1','tok_other_f1') ORDER BY id`,
  );
  expect(rows.rows).toEqual([
    { id: 'tok_other_f1', revoked: false },
    { id: 'tok_own_c1', revoked: false },
    { id: 'tok_own_f1', revoked: true },
    { id: 'tok_own_f2', revoked: true },
  ]);
});
