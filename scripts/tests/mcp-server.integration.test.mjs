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
let tokensTwo;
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

async function beginAuthorization(user, state = randomUUID()) {
  const { verifier, challenge } = pkcePair();
  const query = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: callback,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    scope: 'glyph:read',
    resource,
    state,
  });
  const response = await appRequest(`/authorize?${query}`, { user });
  const html = await response.text();
  const cookie = response.headers.get('set-cookie')?.split(';', 1)[0];
  const nonce = html.match(/name="nonce" value="([^"]+)"/)?.[1];
  expect(response.status).toBe(200);
  expect(html).toContain('Redirecting to:');
  expect(cookie).toContain('glyph_mcp_consent=');
  expect(nonce).toBeTruthy();
  return { verifier, state, cookie, nonce };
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

async function issueTokens(user) {
  const pending = await beginAuthorization(user);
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
      redirect_uris: [callback, 'http://localhost/callback'],
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      scope: 'glyph:read',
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
  await messageFixture(h.sql, { ownerId: ownerOne });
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
  pendingOne = await beginAuthorization(ownerOne, 'state-one');
  tokensTwo = await issueTokens(ownerTwo);
});

afterAll(async () => {
  if (h) await h.close();
});

test('discovery, registration limits, and unauthenticated requests are guarded', async () => {
  const discovery = await appRequest('/.well-known/oauth-authorization-server');
  expect(discovery.status).toBe(200);
  const metadata = await discovery.json();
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

test('PKCE consent binds two users and MCP tools retain shared/private boundaries', async () => {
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
  expect(
    untrusted.body.result.tools.every(
      (tool) => tool.annotations?.readOnlyHint === true,
    ),
  ).toBe(true);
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
      'search_library_documents',
      'read_library_document',
      'search_my_opportunities',
    ].sort(),
  );

  const sharedLeads = await mcpRequest(
    ownerOneTokens.access_token,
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
    ownerOneTokens.access_token,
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
    ownerOneTokens.access_token,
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
    ownerOneTokens.access_token,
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

test('authenticated requests stop at the account budget without sharing another account quota', async () => {
  let limited;
  for (let i = 0; i <= 60; i += 1) {
    limited = await mcpRequest(tokensTwo.access_token, 20 + i, 'tools/list');
    if (limited.response.status === 429) break;
    expect(limited.response.status).toBe(200);
  }
  expect(limited.response.status).toBe(429);
  expect(limited.response.headers.get('retry-after')).toBe('60');
  const independentTokens = await issueTokens(h.identity());
  const independent = await mcpRequest(
    independentTokens.access_token,
    100,
    'tools/list',
  );
  expect(independent.response.status).toBe(200);
});
