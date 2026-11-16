import { afterAll, beforeAll, expect, test } from 'vitest';
import { createHash } from 'node:crypto';
import { edge } from './helpers/service-harness.mjs';
import { messageFixture } from '../lib/database-fixture.mjs';

let h;
beforeAll(async () => {
  h = await (await import('./helpers/service-harness.mjs')).serviceHarness();
});
afterAll(async () => {
  await h?.close();
});
async function issue(user = h.identity()) {
  const response = await h.request('/read-access', {
    user,
    method: 'POST',
    body: { label: 'McpRib fixture' },
  });
  expect(response.status).toBe(201);
  return { user, ...(await response.json()) };
}
const bearer = (token) => ({ authorization: `Bearer ${token}` });

test('creation requires an actual session and same-origin consent', async () => {
  for (const options of [{}, { user: h.identity(), session: null }])
    expect(
      (
        await h.request('/read-access', {
          ...options,
          method: 'POST',
          body: { label: 'No' },
        })
      ).status,
    ).toBe(401);
  expect(
    (
      await h.request('/read-access', {
        user: h.identity(),
        method: 'POST',
        headers: { origin: 'https://attacker.invalid' },
        body: { label: 'No' },
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await h.request('/read-access', {
        user: h.identity(),
        method: 'POST',
        body: { label: '   ' },
      })
    ).status,
  ).toBe(400);
});
test('credentials are hashed, list metadata omits secrets, and external auth needs no browser cookie', async () => {
  const { user, token, grant } = await issue();
  expect(token).toMatch(/^glyph_ro_[a-f0-9]{64}$/);
  const [row] = (
    await h.sql('SELECT * FROM glyph_read_access WHERE id=$1', [grant.id])
  ).rows;
  expect(row.token_hash).toBe(createHash('sha256').update(token).digest('hex'));
  expect(JSON.stringify(row)).not.toContain(token);
  const list = await (await h.request('/read-access', { user })).json();
  expect(list).toEqual([grant]);
  expect(JSON.stringify(list)).not.toContain(row.token_hash);
  expect(new Date(grant.expiresAt) - new Date(grant.createdAt)).toBe(
    30 * 86400000,
  );
  const connected = await h.request('/external/connection', {
    session: null,
    headers: bearer(token),
  });
  expect(connected.status).toBe(200);
  expect(connected.headers.get('cache-control')).toBe('private, no-store');
  expect(await connected.json()).toEqual(grant);
});
test('snapshot uses only the grant owner and projects out bodies, Bcc, tokens and files', async () => {
  const { user, token } = await issue();
  const own = await messageFixture(h.sql, { ownerId: user });
  const other = await messageFixture(h.sql, { ownerId: h.identity() });
  for (const [id, owner, messageId] of [
    ['own', user, own.id],
    ['other', other.ownerId, other.id],
  ]) {
    await h.sql(
      `INSERT INTO glyph_contacts (id, owner_id, first_name, last_name, email, email_suffix)
      VALUES ($1, $2, 'Fixture', 'Contact', $3, 'example.invalid')`,
      [id, owner, `${id}@example.invalid`],
    );
    await h.sql(
      `INSERT INTO glyph_events (id, message_id, type, source, fingerprint)
      VALUES ($1, $2, 'click', 'Fixture', $1)`,
      [id, messageId],
    );
  }
  const response = await h.request('/external/snapshot', {
    headers: bearer(token),
  });
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body.messages.map((m) => m.id)).toEqual([own.id]);
  expect(body.contacts.map((c) => c.id)).toEqual(['own']);
  expect(body.activities.map((e) => e.id)).toEqual(['own']);
  expect(JSON.stringify(body)).not.toContain(other.id);
  expect(Object.keys(body.messages[0]).sort()).toEqual([
    'id',
    'recipientEmail',
    'sentAt',
    'status',
    'subject',
  ]);
  expect(JSON.stringify(body)).not.toContain(own.token);
  expect(
    (
      await h.request('/external/snapshot?ownerId=other', {
        headers: bearer(token),
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await h.request('/external/snapshot?offset=-1', {
        headers: bearer(token),
      })
    ).status,
  ).toBe(400);
});
test('scoped credentials cannot write, invoke arbitrary routes or become Clerk sessions', async () => {
  const { token } = await issue();
  for (const method of ['POST', 'PATCH', 'DELETE', 'PUT', 'HEAD', 'OPTIONS'])
    expect(
      (
        await h.request('/external/snapshot', {
          method,
          headers: bearer(token),
        })
      ).status,
    ).toBe(405);
  expect(
    (await h.request('/external/messages', { headers: bearer(token) })).status,
  ).toBe(404);
  for (const path of ['/messages', '/settings', '/read-access', '/library'])
    expect((await h.request(path, { headers: bearer(token) })).status).toBe(
      401,
    );
  expect(
    (
      await h.request('/external/connection', {
        headers: { 'X-Glyph-Session-Token': token },
      })
    ).status,
  ).toBe(401);
});
test('revocation is owner-only, idempotent and checked on every new request', async () => {
  const { user, token, grant } = await issue();
  expect(
    (
      await h.request(`/read-access/${grant.id}/revoke`, {
        user: h.identity(),
        method: 'POST',
      })
    ).status,
  ).toBe(404);
  for (let i = 0; i < 2; i++)
    expect(
      (
        await h.request(`/read-access/${grant.id}/revoke`, {
          user,
          method: 'POST',
        })
      ).status,
    ).toBe(200);
  expect(
    (await h.request('/external/connection', { headers: bearer(token) }))
      .status,
  ).toBe(401);
});
test('expiry and malformed credentials fail closed, without provider requests', async () => {
  const { token } = await issue();
  const calls = edge.proxy.mock.calls.length;
  for (const authorization of [
    '',
    'Bearer invalid',
    'Basic ignored',
    `Bearer ${token}extra`,
  ])
    expect(
      (await h.request('/external/connection', { headers: { authorization } }))
        .status,
    ).toBe(401);
  edge.now += 31 * 86400000;
  expect(
    (await h.request('/external/connection', { headers: bearer(token) }))
      .status,
  ).toBe(401);
  expect(edge.proxy.mock.calls.length).toBe(calls);
});
test('concurrent issuance cannot exceed five active credentials for one owner', async () => {
  const user = h.identity();
  const responses = await Promise.all(
    Array.from({ length: 7 }, () =>
      h.request('/read-access', {
        user,
        method: 'POST',
        body: { label: 'Bounded' },
      }),
    ),
  );
  expect(responses.filter((r) => r.status === 201)).toHaveLength(5);
  expect(responses.filter((r) => r.status === 409)).toHaveLength(2);
});
