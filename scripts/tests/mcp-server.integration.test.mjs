import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { messageFixture } from '../lib/database-fixture.mjs';
import { serviceHarness } from './helpers/service-harness.mjs';

let h;
let clientId;
let ownerOne;
let ownerTwo;
let aliceLead;
let bobLead;
let aliceOpportunity;
let bobOpportunity;
let sequenceOne;
let pendingOne;
let tokensOne;
let aliceActivityMessageId;
let bobActivityMessageId;
let aliceBookingId;
let bobBookingId;
let tokensTwo;
let tokensTwoActivity;
let tokensTwoReadOnly;
const callback = 'https://claude.ai/api/mcp/auth_callback';
const resource = 'https://glyph.example/api/mcp';

function requestHeaders(user) {
  return {
    origin: 'https://glyph.example',
    'x-forwarded-host': 'glyph.example',
    'x-forwarded-proto': 'https',
    ...(user
      ? { 'x-test-user': user, 'x-test-session': `${user}-session` }
      : {}),
  };
}

async function appRequest(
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

function pkcePair() {
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

async function beginAuthorization(user, state = randomUUID(), scopes) {
  const { verifier, challenge } = pkcePair();
  const values = {
    response_type: 'code',
    client_id: clientId,
    redirect_uri: callback,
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

async function approveAuthorization(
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

async function exchangeCode(code, verifier) {
  return appRequest('/token', {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: clientId,
      code,
      code_verifier: verifier,
      redirect_uri: callback,
      resource,
    }),
  });
}

async function issueTokens(user, scopes) {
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

async function mcpRequest(token, id, method, params = {}) {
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

async function insertSequence(owner, name, body) {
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

async function insertSequenceEnrollees(owner, sequenceId, count) {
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

beforeAll(async () => {
  vi.stubEnv('SESSION_SECRET', 'mcp-test-session-signing-key');
  vi.stubEnv('GLYPH_MCP_PUBLIC_ORIGIN', 'https://glyph.example');
  vi.stubEnv('GLYPH_GMAIL_OAUTH_ORIGIN', 'https://glyph.example');
  h = await serviceHarness();
  ownerOne = h.identity();
  ownerTwo = h.identity();

  const registration = await appRequest('/register', {
    method: 'POST',
    body: {
      client_name: 'Claude integration test',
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
  tokensTwo = await issueTokens(ownerTwo);
  tokensTwoActivity = await issueTokens(ownerTwo, [
    'glyph:read',
    'glyph:activity:read',
  ]);
  tokensTwoReadOnly = await issueTokens(ownerTwo, ['glyph:read']);
});

afterAll(async () => {
  if (h) await h.close();
});

test('discovery, registration limits, and unauthenticated requests are guarded', async () => {
  const discovery = await appRequest('/.well-known/oauth-authorization-server');
  expect(discovery.status).toBe(200);
  const metadata = await discovery.json();
  expect(metadata.scopes_supported).toContain('glyph:company:research');
  expect(metadata.registration_endpoint).toBe('https://glyph.example/register');
  expect(metadata.code_challenge_methods_supported).toContain('S256');
  expect(metadata.token_endpoint_auth_methods_supported).toEqual(['none']);
  expect(metadata.revocation_endpoint_auth_methods_supported).toEqual(['none']);

  const protectedResource = await appRequest(
    '/.well-known/oauth-protected-resource/api/mcp',
  );
  expect(protectedResource.status).toBe(200);
  expect((await protectedResource.json()).resource).toBe(resource);

  const badClient = await appRequest('/register', {
    method: 'POST',
    body: {
      redirect_uris: ['https://attacker.example/callback'],
      token_endpoint_auth_method: 'none',
    },
  });
  expect(badClient.status).toBe(400);

  const denied = await appRequest('/api/mcp', {
    method: 'POST',
    body: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} },
  });
  expect(denied.status).toBe(401);
  expect(denied.headers.get('www-authenticate')).toContain(
    '/.well-known/oauth-protected-resource/api/mcp',
  );
});

test('company research tools require explicit new consent and do not escalate existing grants', async () => {
  const previous = await mcpRequest(
    tokensTwoReadOnly.access_token,
    9501,
    'tools/list',
  );
  expect(
    previous.body.result.tools.some(
      (tool) => tool.name === 'claim_company_research',
    ),
  ).toBe(false);
  const pending = await beginAuthorization(ownerTwo, randomUUID(), [
    'glyph:read',
    'glyph:company:research',
  ]);
  expect(pending.html).toContain('save ad-library links');
  expect(pending.html).toContain('cannot send, enroll or delete');
  const tokens = await issueTokens(ownerTwo, [
    'glyph:read',
    'glyph:company:research',
  ]);
  expect(tokens.scope).toContain('glyph:company:research');
  const listing = await mcpRequest(tokens.access_token, 9502, 'tools/list');
  const names = listing.body.result.tools.map((tool) => tool.name);
  expect(names).toEqual(
    expect.arrayContaining([
      'configure_company_research',
      'list_company_research_jobs',
      'claim_company_research',
      'complete_company_research',
      'fail_company_research',
      'get_company_research',
    ]),
  );
  const configured = await mcpRequest(tokens.access_token, 9503, 'tools/call', {
    name: 'configure_company_research',
    arguments: { enabled: true },
  });
  expect(configured.body.result.isError).not.toBe(true);
  expect(JSON.parse(configured.body.result.content[0].text)).toMatchObject({
    enabled: true,
    baselineComplete: false,
  });
  const scanned = await mcpRequest(tokens.access_token, 9504, 'tools/call', {
    name: 'list_company_research_jobs',
    arguments: {},
  });
  expect(scanned.body.result.isError).not.toBe(true);
  expect(JSON.parse(scanned.body.result.content[0].text)).toMatchObject({
    discovery: { baselineComplete: true, discovered: 0 },
  });
  const denied = await mcpRequest(
    tokensTwoReadOnly.access_token,
    9505,
    'tools/call',
    {
      name: 'configure_company_research',
      arguments: { enabled: false },
    },
  );
  expect(denied.body.error ?? denied.body.result?.isError).toBeTruthy();
});

test('MCP sign-in return stays same-origin and rejects an unregistered callback after authentication', async () => {
  const values = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: 'https://untrusted.example/callback',
    code_challenge: pkcePair().challenge,
    code_challenge_method: 'S256',
    resource,
    state: 'untrusted-callback-state',
  });
  const anonymous = await appRequest(`/authorize?${values}`);
  expect(anonymous.status).toBe(302);
  const location = new URL(
    anonymous.headers.get('location'),
    'https://glyph.example',
  );
  expect(location.origin).toBe('https://glyph.example');
  expect(location.pathname).toBe('/sign-in');
  const returnPath = location.searchParams.get('redirect_url');
  expect(returnPath).toContain('/authorize?');
  expect(
    new URL(returnPath, 'https://glyph.example').searchParams.get(
      'redirect_uri',
    ),
  ).toBe('https://untrusted.example/callback');

  const authenticated = await appRequest(returnPath, { user: ownerOne });
  expect(authenticated.status).toBeGreaterThanOrEqual(400);
  expect(authenticated.headers.get('location')).toBeNull();
  expect(authenticated.headers.get('location') ?? '').not.toContain(
    'untrusted.example',
  );
});

test('Streamable HTTP initializes and rejects malformed and oversized requests', async () => {
  const stream = await appRequest('/api/mcp', {
    headers: {
      authorization: `Bearer ${tokensTwo.access_token}`,
      accept: 'text/event-stream',
      'MCP-Protocol-Version': '2025-06-18',
    },
  });
  expect(stream.status).toBe(405);
  expect(stream.headers.get('allow')).toBe('POST');
  expect(stream.headers.get('cache-control')).toBe('no-store');

  const initialized = await mcpRequest(
    tokensTwo.access_token,
    10,
    'initialize',
    {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'Glyph contract client', version: '1.0.0' },
    },
  );
  expect(initialized.response.status).toBe(200);
  expect(initialized.body.result.serverInfo.name).toBe('Glyph');
  expect(initialized.body.result.capabilities.tools).toBeDefined();
  expect(initialized.response.headers.get('mcp-session-id')).toBeNull();

  const malformed = await appRequest('/api/mcp', {
    method: 'POST',
    body: { notJsonRpc: true },
    headers: {
      authorization: `Bearer ${tokensTwo.access_token}`,
      accept: 'application/json, text/event-stream',
    },
  });
  expect(malformed.status).toBe(400);
  const oversized = await appRequest('/api/mcp', {
    method: 'POST',
    body: { payload: 'x'.repeat(513 * 1024) },
    headers: { authorization: `Bearer ${tokensTwo.access_token}` },
  });
  expect(oversized.status).toBe(413);
});

test('MCP bounds wide objects and arrays before tool schema validation', async () => {
  const shapes = [
    Array(10_000).fill(0),
    Object.fromEntries(
      Array.from({ length: 10_000 }, (_, index) => [`field${index}`, 0]),
    ),
  ];
  for (const extra of shapes) {
    const rejected = await mcpRequest(
      tokensTwo.access_token,
      11,
      'tools/call',
      { name: 'search_contacts', arguments: { extra } },
    );
    expect(rejected.response.status).toBe(200);
    expect(rejected.body.result.isError).toBe(true);
    expect(JSON.stringify(rejected.body.result.content)).toMatch(
      /maximum of 10000 elements/,
    );
  }
  // Two object members + 9,998 array values are exactly the configured limit.
  // Unknown schema keys would otherwise be stripped, not validated recursively.
  const allowed = await mcpRequest(tokensTwo.access_token, 12, 'tools/call', {
    name: 'search_contacts',
    arguments: {
      query: 'no-fixture-matches-this',
      extra: Array(9_998).fill(0),
    },
  });
  expect(allowed.response.status).toBe(200);
  expect(allowed.body.error).toBeUndefined();
  expect(allowed.body.result.isError).not.toBe(true);
});

test('MCP refuses otherwise valid tokens issued for another resource', async () => {
  const tokens = await issueTokens(ownerTwo);
  const tokenHash = createHash('sha256')
    .update(tokens.access_token)
    .digest('hex');
  for (const wrongResource of [
    'https://other.example/api/mcp',
    'https://glyph.example/api/other',
    `${resource}?audience=other`,
  ]) {
    await h.sql(
      'UPDATE glyph_mcp_tokens SET resource=$1 WHERE access_token_hash=$2',
      [wrongResource, tokenHash],
    );
    for (const method of ['POST', 'GET', 'DELETE']) {
      const rejected = await appRequest('/api/mcp', {
        method,
        headers: {
          authorization: `Bearer ${tokens.access_token}`,
          accept: 'application/json, text/event-stream',
        },
        ...(method === 'POST'
          ? { body: { jsonrpc: '2.0', id: 13, method: 'tools/list' } }
          : {}),
      });
      expect(rejected.status).toBe(401);
      expect(rejected.headers.get('www-authenticate')).toContain(
        'invalid_token',
      );
    }
  }
  await h.sql(
    'UPDATE glyph_mcp_tokens SET resource=$1 WHERE access_token_hash=$2',
    [resource, tokenHash],
  );
  const accepted = await mcpRequest(tokens.access_token, 14, 'tools/list');
  expect(accepted.response.status).toBe(200);
  expect(accepted.body.result.tools.length).toBeGreaterThan(0);
});

test('PKCE consent binds users and scoped MCP tools remain discoverable', async () => {
  const stolen = await approveAuthorization(ownerTwo, pendingOne);
  expect(stolen.status).toBe(400);
  const badOrigin = await approveAuthorization(
    ownerOne,
    pendingOne,
    'https://evil.example',
  );
  expect(badOrigin.status).toBe(403);

  const callbackResponse = await approveAuthorization(ownerOne, pendingOne);
  expect(callbackResponse.status).toBe(303);
  const code = new URL(
    callbackResponse.headers.get('location'),
  ).searchParams.get('code');
  const rejectedVerifier = await exchangeCode(code, 'incorrect-verifier');
  expect(rejectedVerifier.status).toBe(400);
  const correct = await exchangeCode(code, pendingOne.verifier);
  expect(correct.status).toBe(200);
  const ownerOneTokens = await correct.json();
  tokensOne = ownerOneTokens;
  const replayed = await exchangeCode(code, pendingOne.verifier);
  expect(replayed.status).toBe(400);
  const consentReplay = await approveAuthorization(ownerOne, pendingOne);
  expect(consentReplay.status).toBe(400);

  const untrusted = await mcpRequest(
    ownerOneTokens.access_token,
    1,
    'tools/list',
  );
  expect(untrusted.response.status).toBe(200);
  const toolNames = untrusted.body.result.tools.map((tool) => tool.name);
  expect(toolNames.sort()).toEqual(
    [
      'search_leads',
      'get_lead',
      'search_contacts',
      'get_contact',
      'search_companies',
      'get_company',
      'list_sequences',
      'get_sequence_copy',
      'list_sequence_enrollments',
      'search_library_documents',
      'read_library_document',
      'search_my_opportunities',
      'search_my_email_activity',
      'search_my_booked_meetings',
      'start_individual_sequence_batch',
      'stage_individual_sequences',
      'complete_individual_sequence_batch',
    ].sort(),
  );
  const defaultScopeTools = await mcpRequest(
    tokensTwo.access_token,
    36,
    'tools/list',
  );
  const defaultToolNames = defaultScopeTools.body.result.tools.map(
    (tool) => tool.name,
  );
  expect(defaultToolNames).toContain('search_my_email_activity');
  expect(defaultToolNames).toContain('search_my_booked_meetings');
  expect(defaultToolNames).toContain('start_individual_sequence_batch');
  expect(defaultToolNames).toContain('stage_individual_sequences');
  expect(defaultToolNames).toContain('complete_individual_sequence_batch');
  expect(defaultToolNames).toContain('list_sequence_enrollments');
  const explicitReadOnlyTools = await mcpRequest(
    tokensTwoReadOnly.access_token,
    37,
    'tools/list',
  );
  const explicitReadOnlyNames = explicitReadOnlyTools.body.result.tools.map(
    (tool) => tool.name,
  );
  expect(explicitReadOnlyNames).toContain('search_my_email_activity');
  expect(explicitReadOnlyNames).toContain('search_my_booked_meetings');
  expect(explicitReadOnlyNames).toContain('start_individual_sequence_batch');
  expect(explicitReadOnlyNames).toContain('stage_individual_sequences');
  expect(explicitReadOnlyNames).toContain('complete_individual_sequence_batch');
  expect(explicitReadOnlyNames).toContain('list_sequence_enrollments');

  const wrongOrigin = await appRequest('/api/mcp', {
    method: 'POST',
    body: { jsonrpc: '2.0', id: 9, method: 'tools/list', params: {} },
    headers: {
      authorization: `Bearer ${ownerOneTokens.access_token}`,
      'x-forwarded-host': 'glyph-mail.example',
    },
  });
  expect(wrongOrigin.status).toBe(401);
});

test('Shared MCP business reads preserve private opportunity and sequence boundaries', async () => {
  const sharedLeads = await mcpRequest(
    tokensOne.access_token,
    2,
    'tools/call',
    {
      name: 'search_leads',
      arguments: { query: 'lead' },
    },
  );
  const leadText = sharedLeads.body.result.content[0].text;
  expect(leadText).toContain(aliceLead.email);
  expect(leadText).toContain(bobLead.email);
  expect(leadText).not.toContain('private note');
  expect(leadText).not.toContain('Fixture body');

  const privateOpportunities = await mcpRequest(
    tokensOne.access_token,
    3,
    'tools/call',
    {
      name: 'search_my_opportunities',
      arguments: { query: 'opportunity', ownerId: ownerTwo },
    },
  );
  const opportunityText = privateOpportunities.body.result.content[0].text;
  expect(opportunityText).toContain(aliceOpportunity.email);
  expect(opportunityText).not.toContain(bobOpportunity.email);

  const sharedSequences = await mcpRequest(
    tokensOne.access_token,
    4,
    'tools/call',
    {
      name: 'list_sequences',
      arguments: { query: 'shared' },
    },
  );
  const sequenceText = sharedSequences.body.result.content[0].text;
  expect(sequenceText).toContain('Alice shared sequence');
  expect(sequenceText).toContain('Bob shared sequence');
  expect(sequenceText).not.toContain('private.snapshot@secret.example');
  expect(sequenceText).not.toContain('PRIVATE SNAPSHOT BODY');

  const sequenceCopy = await mcpRequest(
    tokensOne.access_token,
    5,
    'tools/call',
    { name: 'get_sequence_copy', arguments: { id: sequenceOne } },
  );
  expect(sequenceCopy.body.result.content[0].text).toContain(
    'Generic Alice template',
  );
  expect(sequenceCopy.body.result.content[0].text).not.toContain(
    'PRIVATE SNAPSHOT BODY',
  );
});

test('MCP enrollee reads expose only shared identity to scoped clients', async () => {
  const sequenceEnrollees = await mcpRequest(
    tokensTwo.access_token,
    40,
    'tools/call',
    {
      name: 'list_sequence_enrollments',
      arguments: { sequenceId: sequenceOne },
    },
  );
  const enrollmentText = sequenceEnrollees.body.result.content[0].text;
  expect(enrollmentText).toContain('Private Snapshot');
  expect(enrollmentText).toContain('private.snapshot@secret.example');
  expect(enrollmentText).toContain('"status":"active"');
  expect(enrollmentText).not.toContain('sender@acme.example');
  expect(enrollmentText).not.toContain('PRIVATE SNAPSHOT BODY');
});

test('MCP enrollee pages stay bounded and do not repeat rows', async () => {
  const sequence = await insertSequence(
    ownerOne,
    'MCP paged sequence',
    'Generic',
  );
  await insertSequenceEnrollees(ownerOne, sequence, 51);
  const firstPage = await mcpRequest(tokensTwo.access_token, 41, 'tools/call', {
    name: 'list_sequence_enrollments',
    arguments: { sequenceId: sequence },
  });
  const first = JSON.parse(firstPage.body.result.content[0].text);
  expect(first.enrollments).toHaveLength(50);
  expect(first.hasMore).toBe(true);

  const secondPage = await mcpRequest(
    tokensTwo.access_token,
    42,
    'tools/call',
    {
      name: 'list_sequence_enrollments',
      arguments: { sequenceId: sequence, offset: 50 },
    },
  );
  const second = JSON.parse(secondPage.body.result.content[0].text);
  expect(second.enrollments).toHaveLength(1);
  expect(second.hasMore).toBe(false);
  expect(first.enrollments.map((row) => row.email)).not.toContain(
    second.enrollments[0].email,
  );
});

test('new OAuth requests receive every scope; already-issued grants stay unchanged', async () => {
  const pending = await beginAuthorization(ownerTwo, randomUUID(), [
    'glyph:read',
  ]);
  expect(pending.html).toContain('<code>glyph:read</code>');
  expect(pending.html).toContain('<code>glyph:activity:read</code>');
  expect(pending.html).toContain('<code>glyph:sequence:draft</code>');
  expect(pending.html).toContain(
    '<code>glyph:sequence:enrollments:read</code>',
  );
  expect(pending.html).toContain(
    'names, email addresses, and enrollment status',
  );
  expect(pending.html).toContain('confirmed meeting times');
  expect(pending.html).toContain(
    'stage private, personalized Salesforce Lead sequence drafts',
  );
  const consent = await approveAuthorization(ownerTwo, pending);
  expect(consent.status).toBe(303);
  const location = new URL(consent.headers.get('location'));
  const issued = await exchangeCode(
    location.searchParams.get('code'),
    pending.verifier,
  );
  expect(issued.status).toBe(200);
  const token = await issued.json();
  expect(token.scope).toContain('glyph:activity:read');
  expect(token.scope).toContain('glyph:sequence:draft');
  expect(token.scope).toContain('glyph:sequence:enrollments:read');
  const available = await mcpRequest(token.access_token, 38, 'tools/list');
  const names = available.body.result.tools.map((tool) => tool.name);
  expect(names).toContain('search_my_email_activity');
  expect(names).toContain('search_my_booked_meetings');
  expect(names).toContain('start_individual_sequence_batch');
  expect(names).toContain('stage_individual_sequences');
  expect(names).toContain('complete_individual_sequence_batch');
  expect(names).toContain('list_sequence_enrollments');

  const legacyHash = createHash('sha256')
    .update(tokensTwoReadOnly.access_token)
    .digest('hex');
  await h.sql(
    `UPDATE glyph_mcp_tokens SET scopes=ARRAY['glyph:read']::text[]
     WHERE access_token_hash=$1`,
    [legacyHash],
  );
  const legacy = await mcpRequest(
    tokensTwoReadOnly.access_token,
    39,
    'tools/list',
  );
  const legacyNames = legacy.body.result.tools.map((tool) => tool.name);
  expect(legacyNames).not.toContain('search_my_email_activity');
  expect(legacyNames).not.toContain('search_my_booked_meetings');
  expect(legacyNames).not.toContain('start_individual_sequence_batch');
  expect(legacyNames).not.toContain('stage_individual_sequences');
  expect(legacyNames).not.toContain('complete_individual_sequence_batch');
  expect(legacyNames).not.toContain('list_sequence_enrollments');
  const deniedEnrollmentRead = await mcpRequest(
    tokensTwoReadOnly.access_token,
    43,
    'tools/call',
    {
      name: 'list_sequence_enrollments',
      arguments: { sequenceId: sequenceOne },
    },
  );
  expect(deniedEnrollmentRead.body.result.isError).toBe(true);
});

test('shared contact identities are readable without revealing mailbox content', async () => {
  const searched = await mcpRequest(tokensTwo.access_token, 11, 'tools/call', {
    name: 'search_contacts',
    arguments: { query: 'alice.lead' },
  });
  expect(searched.body.result.content[0].text).toContain(aliceLead.email);
  const detail = await mcpRequest(tokensTwo.access_token, 12, 'tools/call', {
    name: 'get_contact',
    arguments: { id: aliceLead.id },
  });
  const contact = JSON.parse(detail.body.result.content[0].text);
  expect(Object.keys(contact).sort()).toEqual(
    ['id', 'firstName', 'lastName', 'email', 'company'].sort(),
  );
  expect(contact.email).toBe(aliceLead.email);
});

test('MCP activity reads stay account-bound and omit correspondence and tracking secrets', async () => {
  const own = await mcpRequest(tokensOne.access_token, 30, 'tools/call', {
    name: 'search_my_email_activity',
    arguments: {
      recipientEmail: aliceLead.email,
      since: new Date(Date.now() - 86_400_000).toISOString(),
    },
  });
  const result = JSON.parse(own.body.result.content[0].text);
  expect(result.total).toBe(3);
  expect(result.items.map((item) => item.type).sort()).toEqual([
    'click',
    'open',
    'reply',
  ]);
  expect(
    result.items.every((item) => item.recipientEmail === aliceLead.email),
  ).toBe(true);
  expect(result.items.find((item) => item.type === 'open')).toMatchObject({
    automated: true,
    signalConfidence: 'approximate',
    recipientAttribution: 'single_recipient',
  });
  const serialized = JSON.stringify(result);
  expect(serialized).not.toContain('Fixture body');
  expect(serialized).not.toContain('Fixture subject');
  expect(serialized).not.toContain('private-click-token');
  const otherOwner = await mcpRequest(
    tokensTwoActivity.access_token,
    31,
    'tools/call',
    {
      name: 'search_my_email_activity',
      arguments: { recipientEmail: aliceLead.email },
    },
  );
  expect(JSON.parse(otherOwner.body.result.content[0].text).total).toBe(0);
  const invalidWindow = await mcpRequest(
    tokensOne.access_token,
    32,
    'tools/call',
    {
      name: 'search_my_email_activity',
      arguments: {
        since: '2026-01-02T00:00:00Z',
        until: '2026-01-01T00:00:00Z',
      },
    },
  );
  expect(invalidWindow.body.result.isError).toBe(true);
});

test('MCP booked-meeting reads match guest email and remain account-bound', async () => {
  const own = await mcpRequest(tokensOne.access_token, 33, 'tools/call', {
    name: 'search_my_booked_meetings',
    arguments: { guestEmail: aliceLead.email },
  });
  const result = JSON.parse(own.body.result.content[0].text);
  expect(result.total).toBe(1);
  expect(result.items[0]).toMatchObject({
    id: aliceBookingId,
    timezone: 'America/Los_Angeles',
    durationMinutes: 30,
    guestEmail: aliceLead.email,
  });
  expect(result.items[0].startsAt).toBeTruthy();
  expect(result.items[0].endsAt).toBeTruthy();
  expect(JSON.stringify(result)).not.toContain('google-event-');
  const otherOwner = await mcpRequest(
    tokensTwoActivity.access_token,
    34,
    'tools/call',
    {
      name: 'search_my_booked_meetings',
      arguments: { guestEmail: aliceLead.email },
    },
  );
  expect(JSON.parse(otherOwner.body.result.content[0].text).total).toBe(0);
  const ownerTwoOwnBooking = await mcpRequest(
    tokensTwoActivity.access_token,
    35,
    'tools/call',
    { name: 'search_my_booked_meetings', arguments: {} },
  );
  const ownerTwoResult = JSON.parse(
    ownerTwoOwnBooking.body.result.content[0].text,
  );
  expect(ownerTwoResult.items.map((item) => item.id)).toEqual([bobBookingId]);
  expect(ownerTwoResult.items[0].guestEmail).toBeNull();
});

test('Library reads exclude private attachments and sanitize dependency failures', async () => {
  const libraryId = randomUUID();
  const privateId = randomUUID();
  await h.sql(
    `INSERT INTO glyph_attachments
     (id,owner_id,name,size,content_type,object_path,generation,library_category)
     VALUES ($1,$2,'Shared MCP guide',100,'text/plain','/fixture/shared','1','sales'),
            ($3,$2,'Private email attachment',100,'text/plain','/fixture/private','1',null)`,
    [libraryId, ownerOne, privateId],
  );
  const searched = await mcpRequest(tokensTwo.access_token, 13, 'tools/call', {
    name: 'search_library_documents',
    arguments: {},
  });
  expect(searched.body.result.content[0].text).toContain('Shared MCP guide');
  expect(searched.body.result.content[0].text).not.toContain(
    'Private email attachment',
  );
  const privateRead = await mcpRequest(
    tokensTwo.access_token,
    14,
    'tools/call',
    {
      name: 'read_library_document',
      arguments: { id: privateId },
    },
  );
  expect(privateRead.body.result.content[0].text).toContain('not found');
  const library = await import('../../artifacts/api-server/src/lib/library.ts');
  const download = vi.spyOn(library, 'downloadSharedLibraryFile');
  try {
    download.mockResolvedValue({ content: Buffer.from('Shared MCP text') });
    const readable = await mcpRequest(
      tokensTwo.access_token,
      15,
      'tools/call',
      {
        name: 'read_library_document',
        arguments: { id: libraryId },
      },
    );
    expect(readable.body.result.content[0].text).toContain('Shared MCP text');
    download.mockRejectedValue(
      new Error('private dependency credential details'),
    );
    const unavailable = await mcpRequest(
      tokensTwo.access_token,
      16,
      'tools/call',
      {
        name: 'read_library_document',
        arguments: { id: libraryId },
      },
    );
    expect(unavailable.body.result.isError).toBe(true);
    expect(unavailable.body.result.content[0].text).not.toContain('credential');
    expect(unavailable.body.result.content[0].text).toContain(
      'Glyph could not complete this read',
    );
  } finally {
    download.mockRestore();
  }
});

test('MCP refuses deletion requests and leaves all fixture business records intact', async () => {
  const snapshot = () =>
    h.sql(`
    SELECT
      (SELECT jsonb_agg(to_jsonb(c) ORDER BY id) FROM glyph_contacts c) AS contacts,
      (SELECT jsonb_agg(to_jsonb(c) ORDER BY owner_id,contact_email) FROM glyph_crm_records c) AS crm,
      (SELECT jsonb_agg(to_jsonb(s) ORDER BY id) FROM glyph_sequences s) AS sequences,
      (SELECT jsonb_agg(to_jsonb(e) ORDER BY id) FROM glyph_sequence_enrollments e) AS enrollments,
      (SELECT jsonb_agg(to_jsonb(a) ORDER BY id) FROM glyph_attachments a) AS attachments,
      (SELECT jsonb_agg(to_jsonb(m) ORDER BY id) FROM glyph_messages m) AS messages`);
  const before = await snapshot();
  const denied = await appRequest('/api/mcp', {
    method: 'DELETE',
    headers: { authorization: `Bearer ${tokensTwo.access_token}` },
  });
  expect(denied.status).toBe(405);
  expect(denied.headers.get('allow')).toBe('POST');
  for (const name of [
    'delete_contact',
    'delete_sequence',
    'delete_library_document',
  ]) {
    const attempt = await mcpRequest(
      tokensTwo.access_token,
      110,
      'tools/call',
      {
        name,
        arguments: { id: aliceLead.id },
      },
    );
    expect(attempt.body.result.isError).toBe(true);
    expect(attempt.body.result.content[0].text).toContain(
      `Tool ${name} not found`,
    );
  }
  const after = await snapshot();
  expect(after.rows).toEqual(before.rows);
});

test('refresh rotates stored hashes and revocation immediately blocks access', async () => {
  const refreshed = await appRequest('/token', {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: clientId,
      refresh_token: tokensOne.refresh_token,
      resource,
    }),
  });
  expect(refreshed.status).toBe(200);
  const rotated = await refreshed.json();
  expect(rotated.refresh_token).not.toBe(tokensOne.refresh_token);
  expect(rotated.access_token).not.toBe(tokensOne.access_token);
  const reusedRefresh = await appRequest('/token', {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: clientId,
      refresh_token: tokensOne.refresh_token,
      resource,
    }),
  });
  expect(reusedRefresh.status).toBe(400);

  const oldAccess = await mcpRequest(tokensOne.access_token, 6, 'tools/list');
  expect(oldAccess.response.status).toBe(401);
  const crossUser = await mcpRequest(tokensTwo.access_token, 7, 'tools/call', {
    name: 'search_my_opportunities',
    arguments: { query: 'opportunity', ownerId: ownerOne },
  });
  expect(crossUser.body.result.content[0].text).toContain(bobOpportunity.email);
  expect(crossUser.body.result.content[0].text).not.toContain(
    aliceOpportunity.email,
  );

  const stored = await h.sql(
    `SELECT access_token_hash,refresh_token_hash FROM glyph_mcp_tokens
     WHERE owner_id=$1`,
    [ownerOne],
  );
  expect(stored.rows).toHaveLength(1);
  expect(stored.rows[0].access_token_hash).not.toBe(rotated.access_token);
  expect(stored.rows[0].refresh_token_hash).not.toBe(rotated.refresh_token);
  expect(stored.rows[0].access_token_hash).toBe(
    createHash('sha256').update(rotated.access_token).digest('hex'),
  );

  const revoked = await appRequest('/revoke', {
    method: 'POST',
    body: new URLSearchParams({
      client_id: clientId,
      token: rotated.access_token,
      token_type_hint: 'access_token',
    }),
  });
  expect(revoked.status).toBe(200);
  const retainedGrant = await h.sql(
    'SELECT revoked_at FROM glyph_mcp_tokens WHERE owner_id=$1',
    [ownerOne],
  );
  expect(retainedGrant.rows).toHaveLength(1);
  expect(retainedGrant.rows[0].revoked_at).not.toBeNull();
  const rejectedAfterRevoke = await mcpRequest(
    rotated.access_token,
    8,
    'tools/list',
  );
  expect(rejectedAfterRevoke.response.status).toBe(401);
});

test('tool bursts do not block connection discovery and both account budgets remain bounded', async () => {
  const busyOwner = h.identity();
  const busyTokens = await issueTokens(busyOwner);
  // Include a second grant: reconnecting must not bypass an account's budget.
  const secondGrant = await issueTokens(busyOwner);
  let limited;
  for (let i = 0; i < 240; i += 1) {
    limited = await mcpRequest(
      busyTokens.access_token,
      1000 + i,
      'tools/call',
      {
        name: 'nonexistent_tool',
        arguments: {},
      },
    );
    expect(limited.response.status).toBe(200);
  }
  limited = await mcpRequest(secondGrant.access_token, 1240, 'tools/call', {
    name: 'nonexistent_tool',
    arguments: {},
  });
  expect(limited.response.status).toBe(429);
  expect(limited.response.headers.get('retry-after')).toBe('60');
  expect(limited.body.id).toBe(1240);
  expect(limited.body.error.data.retryAfterSeconds).toBe(60);
  const connection = await mcpRequest(
    busyTokens.access_token,
    1241,
    'initialize',
    {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'Claude burst regression', version: '1.0' },
    },
  );
  expect(connection.response.status).toBe(200);
  const ping = await mcpRequest(secondGrant.access_token, 1242, 'ping');
  expect(ping.response.status).toBe(200);
  for (let i = 0; i < 118; i += 1) {
    const discovered = await mcpRequest(
      busyTokens.access_token,
      1300 + i,
      'tools/list',
    );
    expect(discovered.response.status).toBe(200);
    if (i === 0) {
      expect(discovered.body.result.tools.map((tool) => tool.name)).toEqual(
        expect.arrayContaining([
          'start_individual_sequence_batch',
          'stage_individual_sequences',
          'complete_individual_sequence_batch',
          'search_my_email_activity',
          'search_my_booked_meetings',
        ]),
      );
    }
  }
  const protocolLimited = await mcpRequest(
    secondGrant.access_token,
    1500,
    'tools/list',
  );
  expect(protocolLimited.response.status).toBe(429);
  const independentTokens = await issueTokens(h.identity());
  const independent = await mcpRequest(
    independentTokens.access_token,
    100,
    'tools/list',
  );
  expect(independent.response.status).toBe(200);
});

test('new grants expose draft tools; legacy grants cannot acquire them by refresh', async () => {
  const owner = h.identity();
  const readOnly = await issueTokens(owner);
  const legacyHash = createHash('sha256')
    .update(readOnly.access_token)
    .digest('hex');
  await h.sql(
    `UPDATE glyph_mcp_tokens SET scopes=ARRAY['glyph:read']::text[]
     WHERE access_token_hash=$1`,
    [legacyHash],
  );
  const pending = await beginAuthorization(owner, randomUUID(), ['glyph:read']);
  expect(pending.html).toContain('<code>glyph:activity:read</code>');
  expect(pending.html).toContain('<code>glyph:sequence:draft</code>');
  expect(pending.html).toContain(
    '<code>glyph:sequence:enrollments:read</code>',
  );
  expect(pending.html).toContain(
    'stage private, personalized Salesforce Lead sequence drafts',
  );
  const scoped = await issueTokens(owner, ['glyph:read']);
  const baseList = await mcpRequest(readOnly.access_token, 201, 'tools/list');
  expect(
    baseList.body.result.tools.some(
      (tool) => tool.name === 'stage_individual_sequences',
    ),
  ).toBe(false);
  expect(
    baseList.body.result.tools.some(
      (tool) => tool.name === 'list_sequence_enrollments',
    ),
  ).toBe(false);
  const draftList = await mcpRequest(scoped.access_token, 202, 'tools/list');
  expect(
    draftList.body.result.tools.some(
      (tool) => tool.name === 'list_sequence_enrollments',
    ),
  ).toBe(true);
  const writes = draftList.body.result.tools.filter(
    (tool) => !tool.annotations.readOnlyHint,
  );
  expect(writes.map((tool) => tool.name).sort()).toEqual([
    'complete_individual_sequence_batch',
    'stage_individual_sequences',
    'start_individual_sequence_batch',
  ]);
  expect(
    writes.every(
      (tool) =>
        tool.annotations.destructiveHint === false &&
        tool.annotations.idempotentHint === true,
    ),
  ).toBe(true);
  expect(
    draftList.body.result.tools.some((tool) =>
      /approve|delete|send_email|(^|_)enroll(_|$)/.test(tool.name),
    ),
  ).toBe(false);
  const deniedCall = await mcpRequest(
    readOnly.access_token,
    203,
    'tools/call',
    {
      name: 'start_individual_sequence_batch',
      arguments: {
        externalId: randomUUID(),
        organizationId: '00D000000000001AAA',
        leadIds: ['00Q000000000001'],
      },
    },
  );
  expect(deniedCall.body.result?.isError || deniedCall.body.error).toBeTruthy();
  const notReviewer = await mcpRequest(scoped.access_token, 204, 'tools/call', {
    name: 'start_individual_sequence_batch',
    arguments: {
      externalId: randomUUID(),
      organizationId: '00D000000000001AAA',
      leadIds: ['00Q000000000001'],
    },
  });
  expect(notReviewer.body.result.isError).toBe(true);
  expect(
    (await h.sql('SELECT count(*)::int AS count FROM glyph_individual_batches'))
      .rows[0].count,
  ).toBe(0);
  const escalation = await appRequest('/token', {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: clientId,
      refresh_token: readOnly.refresh_token,
      scope: 'glyph:read glyph:sequence:draft',
      resource,
    }),
  });
  expect(escalation.status).toBe(400);
});
