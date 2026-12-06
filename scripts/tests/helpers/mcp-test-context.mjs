import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { expect, vi } from 'vitest';
import { messageFixture } from '../../lib/database-fixture.mjs';
import { serviceHarness } from './service-harness.mjs';

export let h;
export let clientId;
export let ownerOne;
export let ownerTwo;
export let aliceLead;
export let bobLead;
export let aliceOpportunity;
export let bobOpportunity;
export let sequenceOne;
export let pendingOne;
export let tokensOne;
export let aliceActivityMessageId;
export let bobActivityMessageId;
export let aliceBookingId;
export let bobBookingId;
export let tokensTwo;
export let tokensTwoActivity;
export let tokensTwoReadOnly;

export const callback = 'https://claude.ai/api/mcp/auth_callback';
export const resource = 'https://glyph.example/api/mcp';

export function requestHeaders(user) {
  return {
    origin: 'https://glyph.example',
    'x-forwarded-host': 'glyph.example',
    'x-forwarded-proto': 'https',
    ...(user
      ? { 'x-test-user': user, 'x-test-session': `${user}-session` }
      : {}),
  };
}

export async function appRequest(
  path,
  { user, method = 'GET', body, headers = {} } = {},
) {
  return fetch(`${h.base}${path}`, {
    method,
    headers: {
      ...requestHeaders(user),
      ...(body instanceof URLSearchParams
        ? { 'content-type': 'application/x-www-form-urlencoded' }
        : body !== undefined
          ? { 'content-type': 'application/json' }
          : {}),
      ...headers,
    },
    ...(body !== undefined
      ? {
          body:
            body instanceof URLSearchParams
              ? body.toString()
              : JSON.stringify(body),
        }
      : {}),
    redirect: 'manual',
  });
}

export function pkcePair() {
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

export async function beginAuthorization(
  user,
  state = randomUUID(),
  scopes,
  redirectUri = callback,
  authorizationClientId = clientId,
) {
  const { verifier, challenge } = pkcePair();
  const values = {
    response_type: 'code',
    client_id: authorizationClientId,
    redirect_uri: redirectUri,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    resource,
    state,
  };
  const query = new URLSearchParams(values);
  if (scopes) query.set('scope', scopes.join(' '));
  const response = await appRequest(`/authorize?${query}`, { user });
  const html = await response.text();
  const cookie = response.headers.get('set-cookie')?.split(';', 1)[0];
  const nonce = html.match(/name="nonce" value="([^"]+)"/)?.[1];
  expect(response.status).toBe(200);
  expect(html).toContain('Redirecting to:');
  expect(cookie).toContain('glyph_mcp_consent=');
  expect(nonce).toBeTruthy();
  return { verifier, state, cookie, nonce, html };
}

export async function approveAuthorization(
  user,
  pending,
  origin = 'https://glyph.example',
) {
  return appRequest('/api/mcp/consent', {
    user,
    method: 'POST',
    body: new URLSearchParams({
      decision: 'approve',
      nonce: pending.nonce,
    }),
    headers: { cookie: pending.cookie, origin },
  });
}

export async function exchangeCode(
  code,
  verifier,
  redirectUri = callback,
  exchangeClientId = clientId,
) {
  return appRequest('/token', {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: exchangeClientId,
      code,
      code_verifier: verifier,
      redirect_uri: redirectUri,
      resource,
    }),
  });
}

export async function issueTokens(user, scopes) {
  const pending = await beginAuthorization(user, randomUUID(), scopes);
  const consent = await approveAuthorization(user, pending);
  expect(consent.status).toBe(303);
  const location = new URL(consent.headers.get('location'));
  expect(location.searchParams.get('state')).toBe(pending.state);
  const code = location.searchParams.get('code');
  expect(code).toBeTruthy();
  const tokenResponse = await exchangeCode(code, pending.verifier);
  expect(tokenResponse.status).toBe(200);
  return tokenResponse.json();
}

export async function mcpRequest(token, id, method, params = {}) {
  const response = await appRequest('/api/mcp', {
    method: 'POST',
    body: { jsonrpc: '2.0', id, method, params },
    headers: {
      authorization: `Bearer ${token}`,
      accept: 'application/json, text/event-stream',
      'MCP-Protocol-Version': '2025-06-18',
    },
  });
  const text = await response.text();
  const dataLine = text.split('\n').find((line) => line.startsWith('data:'));
  return {
    response,
    body: dataLine
      ? JSON.parse(dataLine.slice('data:'.length).trim())
      : JSON.parse(text),
  };
}

async function insertContact(owner, firstName, email, stage) {
  const id = randomUUID();
  const suffix = email.split('@')[1];
  await h.sql(
    `INSERT INTO glyph_contacts
      (id,owner_id,first_name,last_name,email,email_suffix)
     VALUES ($1,$2,$3,'Test',$4,$5)`,
    [id, owner, firstName, email, suffix],
  );
  await h.sql(
    `INSERT INTO glyph_crm_records(owner_id,contact_email,stage,notes)
     VALUES ($1,$2,$3,'private note that MCP must not return')`,
    [owner, email, stage],
  );
  return { id, email };
}

export async function insertSequence(owner, name, body) {
  const id = randomUUID();
  await h.sql(
    `INSERT INTO glyph_sequences(id,owner_id,name,status,steps)
     VALUES ($1,$2,$3,'paused',$4::jsonb)`,
    [
      id,
      owner,
      name,
      JSON.stringify([{ delayHours: 0, subject: 'Generic subject', body }]),
    ],
  );
  return id;
}

export async function insertSequenceEnrollees(owner, sequenceId, count) {
  const emails = Array.from(
    { length: count },
    (_, index) => `mcp-page-${index}@example.invalid`,
  );
  const names = emails.map((_, index) => `Paged ${index}`);
  const contactIds = emails.map(() => randomUUID());
  const enrollmentIds = emails.map(() => randomUUID());
  await h.sql(
    `INSERT INTO glyph_contacts
      (id,owner_id,first_name,last_name,email,email_suffix)
     SELECT rows.id,$1,rows.name,'Recipient',rows.email,'example.invalid'
     FROM unnest($2::text[],$3::text[],$4::text[]) AS rows(id,name,email)`,
    [owner, contactIds, names, emails],
  );
  await h.sql(
    `INSERT INTO glyph_sequence_enrollments
      (id,owner_id,sequence_id,contact_email,contact_name,mailbox_email,origin,steps,status,next_step,next_at)
     SELECT rows.id,$1,$2,rows.email,rows.name,'sender@acme.example','manual',
       $6::jsonb,'active',0,now()
     FROM unnest($3::text[],$4::text[],$5::text[]) AS rows(id,email,name)`,
    [
      owner,
      sequenceId,
      enrollmentIds,
      emails,
      names,
      JSON.stringify([{ delayHours: 0, subject: 'Generic', body: 'Generic' }]),
    ],
  );
}

async function insertBookedMeeting(owner, email) {
  const id = randomUUID();
  const startsAt = new Date(Date.now() + 2 * 86_400_000);
  const endsAt = new Date(startsAt.getTime() + 30 * 60_000);
  await h.sql(
    `INSERT INTO glyph_calendar_booking_offers
      (id,owner_id,token_hash,timezone,duration_minutes,offered_slots,state,expires_at,
       booked_start,booked_end,guest_email_hash,google_event_id,booked_at)
     VALUES ($1,$2,$3,'America/Los_Angeles',30,$4::jsonb,
       'booked',now() + interval '1 day',$5,$6,$7,$8,now())`,
    [
      id,
      owner,
      randomUUID(),
      JSON.stringify([
        { start: startsAt.toISOString(), end: endsAt.toISOString() },
      ]),
      startsAt.toISOString(),
      endsAt.toISOString(),
      createHash('sha256').update(email.toLowerCase()).digest('hex'),
      `google-event-${id}`,
    ],
  );
  return id;
}

export async function setupMcpTestContext() {
  vi.stubEnv('SESSION_SECRET', 'mcp-test-session-signing-key');
  vi.stubEnv('GLYPH_MCP_PUBLIC_ORIGIN', 'https://glyph.example');
  vi.stubEnv('GLYPH_GMAIL_OAUTH_ORIGIN', 'https://glyph.example');
  h = await serviceHarness();
  ownerOne = h.identity();
  ownerTwo = h.identity();

  const registration = await appRequest('/register', {
    method: 'POST',
    body: {
      client_name: 'Glyph MCP Test Client',
      redirect_uris: [callback, 'http://localhost:10222/callback'],
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      scope:
        'glyph:read glyph:activity:read glyph:sequence:draft glyph:sequence:enrollments:read glyph:company:research',
    },
  });
  expect(registration.status).toBe(201);
  clientId = (await registration.json()).client_id;

  aliceLead = await insertContact(
    ownerOne,
    'Alice Lead',
    'alice.lead@acme.example',
    'GTM Lead',
  );
  bobLead = await insertContact(
    ownerTwo,
    'Bob Lead',
    'bob.lead@other.example',
    'GTM Lead',
  );
  aliceOpportunity = await insertContact(
    ownerOne,
    'Alice Opportunity',
    'alice.opportunity@acme.example',
    'Sales Opportunity',
  );
  bobOpportunity = await insertContact(
    ownerTwo,
    'Bob Opportunity',
    'bob.opportunity@other.example',
    'Sales Opportunity',
  );
  await insertContact(
    ownerOne,
    'Snapshot Recipient',
    'private.snapshot@secret.example',
    'GTM Lead',
  );
  const aliceActivityMessage = await messageFixture(h.sql, {
    ownerId: ownerOne,
  });
  aliceActivityMessageId = aliceActivityMessage.id;
  await h.sql(
    `UPDATE glyph_messages SET
       recipient_email=$2, to_emails=ARRAY[$2]::text[]
     WHERE id=$1`,
    [aliceActivityMessageId, aliceLead.email],
  );
  for (const [type, automated, url] of [
    ['open', true, null],
    ['click', false, 'https://example.invalid/path?secret=private-click-token'],
    ['reply', false, null],
  ]) {
    await h.sql(
      `INSERT INTO glyph_events
        (id,message_id,type,automated,source,fingerprint,url,occurred_at)
       VALUES ($1,$2,$3,$4,'fixture',$1,$5,now() - interval '1 hour')`,
      [randomUUID(), aliceActivityMessageId, type, automated, url],
    );
  }
  const bobActivityMessage = await messageFixture(h.sql, {
    ownerId: ownerTwo,
  });
  bobActivityMessageId = bobActivityMessage.id;
  await h.sql(
    `UPDATE glyph_messages SET
       recipient_email=$2, to_emails=ARRAY[$2]::text[]
     WHERE id=$1`,
    [bobActivityMessageId, bobLead.email],
  );
  await h.sql(
    `INSERT INTO glyph_events
      (id,message_id,type,automated,source,fingerprint,occurred_at)
     VALUES ($1,$2,'reply',false,'fixture',$1,now() - interval '30 minutes')`,
    [randomUUID(), bobActivityMessageId],
  );
  aliceBookingId = await insertBookedMeeting(ownerOne, aliceLead.email);
  bobBookingId = await insertBookedMeeting(ownerTwo, bobLead.email);
  sequenceOne = await insertSequence(
    ownerOne,
    'Alice shared sequence',
    'Generic Alice template',
  );
  await insertSequence(ownerTwo, 'Bob shared sequence', 'Generic Bob template');
  await h.sql(
    `INSERT INTO glyph_sequence_enrollments
      (id,owner_id,sequence_id,contact_email,contact_name,mailbox_email,origin,steps,status,next_step,next_at)
     VALUES ($1,$2,$3,'private.snapshot@secret.example','Private Snapshot','sender@acme.example',
       'manual',$4::jsonb,'active',0,now())`,
    [
      randomUUID(),
      ownerOne,
      sequenceOne,
      JSON.stringify([
        {
          delayHours: 0,
          subject: 'Personalized only for one lead',
          body: 'PRIVATE SNAPSHOT BODY',
        },
      ]),
    ],
  );
  pendingOne = await beginAuthorization(ownerOne, 'state-one', [
    'glyph:read',
    'glyph:activity:read',
  ]);
  expect(pendingOne.html).toContain('confirmed meeting times');
  tokensOne = await issueTokens(ownerOne);
  tokensTwo = await issueTokens(ownerTwo);
  tokensTwoActivity = await issueTokens(ownerTwo, [
    'glyph:read',
    'glyph:activity:read',
  ]);
  tokensTwoReadOnly = await issueTokens(ownerTwo, ['glyph:read']);
}

export async function teardownMcpTestContext() {
  if (h) await h.close();
  h = undefined;
  vi.unstubAllEnvs();
}
