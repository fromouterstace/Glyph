import assert from 'node:assert/strict';
import test from 'node:test';
import {
  accountSecurityChecks,
  securitySession,
  summarizeMcpClients,
} from '../artifacts/api-server/src/lib/account-security.ts';

const session = {
  id: 'session_fixture',
  userId: 'owner_fixture',
  status: 'active',
  createdAt: 1000,
  lastActiveAt: 2000,
  expireAt: 3000,
  latestActivity: { ipAddress: '192.0.2.10', browserName: 'Firefox' },
};
const user = {
  id: 'owner_fixture',
  twoFactorEnabled: true,
  primaryEmailAddressId: 'email_fixture',
  emailAddresses: [
    { id: 'email_fixture', verification: { status: 'verified' } },
  ],
};
const checks = (overrides = {}) =>
  accountSecurityChecks({
    user,
    currentSession: session,
    activeSessionCount: 1,
    deniedAdminCount: 0,
    activeMcpGrantCount: 0,
    ...overrides,
  });

test('security sessions reveal only bounded activity metadata and an opaque identifier', () => {
  const result = securitySession(session, user.id, session.id);
  assert.equal(result.current, true);
  assert.equal(result.ipAddress, '192.0.2.10');
  assert.equal(result.browser, 'Firefox');
  assert.equal(result.id.length, 64);
  assert.ok(!JSON.stringify(result).includes(session.id));
  assert.equal(result.startedAt, '1970-01-01T00:00:01.000Z');
});

test('missing or invalid provider IPs remain unknown instead of trusting request headers', () => {
  for (const ipAddress of [undefined, '', 'spoofed, 192.0.2.1', '<script>']) {
    const result = securitySession(
      { ...session, latestActivity: { ipAddress } },
      user.id,
      'other_session',
    );
    assert.equal(result.ipAddress, null);
    assert.equal(result.current, false);
  }
  assert.equal(
    securitySession(
      { ...session, latestActivity: undefined },
      user.id,
      session.id,
    ).ipAddress,
    null,
  );
});

test('security metadata rejects another owner even when the provider returns their session', () => {
  assert.throws(() => securitySession(session, 'different_owner', session.id));
});

test('empty provider labels remain unknown and control characters are removed', () => {
  const result = securitySession(
    {
      ...session,
      status: '',
      latestActivity: { browserName: '\u0000Firefox\u0001', deviceType: '' },
    },
    user.id,
    session.id,
  );
  assert.equal(result.status, 'unknown');
  assert.equal(result.browser, 'Firefox');
  assert.equal(result.device, null);
});

test('provider IPv6 addresses remain available without exposing actor details', () => {
  const result = securitySession(
    {
      ...session,
      actor: { sub: 'private_actor' },
      latestActivity: { ipAddress: '2001:db8::1', deviceType: 'x'.repeat(200) },
    },
    user.id,
    session.id,
  );
  assert.equal(result.ipAddress, '2001:db8::1');
  assert.equal(result.device.length, 100);
  assert.equal(result.impersonated, true);
  assert.ok(!JSON.stringify(result).includes('private_actor'));
});

test('review signals never claim to prove account takeover', () => {
  const result = checks({
    currentSession: { ...session, actor: {} },
    activeSessionCount: 4,
    deniedAdminCount: 2,
    activeMcpGrantCount: 3,
  });
  assert.equal(
    result.find((item) => item.id === 'concurrent-sessions').status,
    'review',
  );
  assert.equal(
    result.find((item) => item.id === 'impersonation').status,
    'review',
  );
  assert.equal(
    result.find((item) => item.id === 'admin-denials').status,
    'review',
  );
  assert.match(
    result.find((item) => item.id === 'mcp-authorizations').detail,
    /3 unrevoked/,
  );
  assert.equal(
    result.find((item) => item.id === 'coverage').status,
    'unavailable',
  );
});

test('MFA and verified email checks reflect provider evidence and missing primary email', () => {
  assert.equal(checks().find((item) => item.id === 'mfa').status, 'enabled');
  assert.equal(
    checks().find((item) => item.id === 'verified-email').status,
    'enabled',
  );
  const result = checks({
    user: { ...user, twoFactorEnabled: false, primaryEmailAddressId: null },
  });
  assert.equal(result.find((item) => item.id === 'mfa').status, 'review');
  assert.equal(
    result.find((item) => item.id === 'verified-email').status,
    'review',
  );
  assert.equal(
    checks({
      user: {
        ...user,
        emailAddresses: [{ id: 'email_fixture', verification: null }],
      },
    }).find((item) => item.id === 'verified-email').status,
    'review',
  );
});

test('MCP client summary groups grants, sanitizes names, deduplicates scopes, and sorts by latest grant', () => {
  const result = summarizeMcpClients([
    {
      clientId: 'frevana',
      clientName: '\u0000Frevana MCP Client\u0007',
      scopes: ['glyph:read', 'glyph:company:research'],
      createdAt: new Date('2026-12-01T10:00:00Z'),
    },
    {
      clientId: 'frevana',
      clientName: 'Frevana MCP Client',
      scopes: ['glyph:read', 'glyph:activity:read'],
      createdAt: new Date('2026-12-05T12:00:00Z'),
    },
    {
      clientId: 'orphan',
      clientName: null,
      scopes: ['glyph:read'],
      createdAt: new Date('2026-12-03T08:00:00Z'),
    },
  ]);
  assert.deepEqual(result, [
    {
      clientId: 'frevana',
      clientName: 'Frevana MCP Client',
      activeGrantCount: 2,
      scopes: ['glyph:activity:read', 'glyph:company:research', 'glyph:read'],
      latestGrantedAt: '2026-12-05T12:00:00.000Z',
    },
    {
      clientId: 'orphan',
      clientName: 'Unknown MCP client',
      activeGrantCount: 1,
      scopes: ['glyph:read'],
      latestGrantedAt: '2026-12-03T08:00:00.000Z',
    },
  ]);
});
