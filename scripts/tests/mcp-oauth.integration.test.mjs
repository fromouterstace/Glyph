import { createHash, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, test } from 'vitest';
import {
  appRequest,
  approveAuthorization,
  beginAuthorization,
  aliceOpportunity,
  bobOpportunity,
  callback,
  clientId,
  exchangeCode,
  h,
  issueTokens,
  mcpRequest,
  ownerOne,
  ownerTwo,
  pendingOne,
  pkcePair,
  resource,
  sequenceOne,
  setupMcpTestContext,
  teardownMcpTestContext,
  tokensOne,
  tokensTwo,
  tokensTwoReadOnly,
} from './helpers/mcp-test-context.mjs';

beforeAll(setupMcpTestContext);
afterAll(teardownMcpTestContext);

test('loopback consent names Frevana and warns that its callback must be running', async () => {
  const registration = await appRequest('/register', {
    method: 'POST',
    body: {
      client_name: 'Frevana MCP Client',
      redirect_uris: ['http://localhost:10222/callback'],
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
    },
  });
  expect(registration.status).toBe(201);
  const frevanaClient = await registration.json();
  const pending = await beginAuthorization(
    ownerOne,
    randomUUID(),
    ['glyph:read'],
    'http://localhost:10222/callback',
    frevanaClient.client_id,
  );

  expect(pending.html).toContain(
    '<title>Connect Frevana MCP Client to Glyph</title>',
  );
  expect(pending.html).toContain(
    '<h1>Connect Frevana MCP Client to Glyph</h1>',
  );
  expect(pending.html).toContain(
    'Keep Frevana MCP Client running so it can receive the authorization response',
  );
  expect(pending.html).toContain('<code>glyph:company:research</code>');
  expect(pending.html).toContain('save ad-library links');
  expect(pending.html).not.toContain('Connect Claude to Glyph');

  const approved = await approveAuthorization(ownerOne, pending);
  expect(approved.status).toBe(303);
  const code = new URL(approved.headers.get('location')).searchParams.get(
    'code',
  );
  const tokenResponse = await exchangeCode(
    code,
    pending.verifier,
    'http://localhost:10222/callback',
    frevanaClient.client_id,
  );
  expect(tokenResponse.status).toBe(200);
  expect((await tokenResponse.json()).scope).toContain(
    'glyph:company:research',
  );

  const multiRedirectRegistration = await appRequest('/register', {
    method: 'POST',
    body: {
      client_name: 'Frevana MCP Client',
      redirect_uris: [callback, 'http://localhost:10222/callback'],
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
    },
  });
  expect(multiRedirectRegistration.status).toBe(201);
  const multiRedirectClient = await multiRedirectRegistration.json();
  const nonMatchingProfile = await beginAuthorization(
    ownerOne,
    randomUUID(),
    ['glyph:read'],
    callback,
    multiRedirectClient.client_id,
  );
  expect(nonMatchingProfile.html).not.toContain(
    '<code>glyph:company:research</code>',
  );

  const otherClientRegistration = await appRequest('/register', {
    method: 'POST',
    body: {
      client_name: 'Another MCP Client',
      redirect_uris: ['http://localhost:10222/callback'],
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
    },
  });
  expect(otherClientRegistration.status).toBe(201);
  const otherClient = await otherClientRegistration.json();
  const otherClientConsent = await beginAuthorization(
    ownerOne,
    randomUUID(),
    ['glyph:read'],
    'http://localhost:10222/callback',
    otherClient.client_id,
  );
  expect(otherClientConsent.html).not.toContain(
    '<code>glyph:company:research</code>',
  );
});

test('consent safely escapes the registered client name', async () => {
  const registration = await appRequest('/register', {
    method: 'POST',
    body: {
      client_name: '<img src=x onerror=alert(1)>',
      redirect_uris: [callback],
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
    },
  });
  expect(registration.status).toBe(201);
  const client = await registration.json();
  const { challenge } = pkcePair();
  const values = new URLSearchParams({
    response_type: 'code',
    client_id: client.client_id,
    redirect_uri: callback,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    resource,
    scope: 'glyph:read',
  });
  const response = await appRequest(`/authorize?${values}`, {
    user: ownerOne,
  });
  const html = await response.text();

  expect(response.status).toBe(200);
  expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  expect(html).not.toContain('<img src=x onerror=alert(1)>');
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
  const anonymous = await appRequest(`/authorize?${values}`, {
    headers: { host: 'attacker.example' },
  });
  expect(anonymous.status).toBe(302);
  expect(anonymous.headers.get('location')).toMatch(/^\/sign-in\?/);
  expect(anonymous.headers.get('location')).not.toContain('attacker.example');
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
      'request_company_research_reauthorization',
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
  expect(explicitReadOnlyNames).toContain(
    'request_company_research_reauthorization',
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

test('Frevana defaults include research while other clients retain the baseline scopes', async () => {
  const pending = await beginAuthorization(ownerTwo, randomUUID(), [
    'glyph:read',
  ]);
  expect(pending.html).toContain('<code>glyph:read</code>');
  expect(pending.html).toContain('<code>glyph:activity:read</code>');
  expect(pending.html).toContain('<code>glyph:sequence:draft</code>');
  expect(pending.html).toContain(
    '<code>glyph:sequence:enrollments:read</code>',
  );
  expect(pending.html).not.toContain('<code>glyph:company:research</code>');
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
  expect(token.scope).not.toContain('glyph:company:research');
  const available = await mcpRequest(token.access_token, 38, 'tools/list');
  const names = available.body.result.tools.map((tool) => tool.name);
  expect(names).toContain('search_my_email_activity');
  expect(names).toContain('search_my_booked_meetings');
  expect(names).toContain('start_individual_sequence_batch');
  expect(names).toContain('stage_individual_sequences');
  expect(names).toContain('complete_individual_sequence_batch');
  expect(names).toContain('list_sequence_enrollments');
  expect(names).toContain('request_company_research_reauthorization');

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

  const rotatedHash = createHash('sha256')
    .update(rotated.access_token)
    .digest('hex');
  const stored = await h.sql(
    `SELECT access_token_hash,refresh_token_hash FROM glyph_mcp_tokens
     WHERE access_token_hash=$1`,
    [rotatedHash],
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
    'SELECT revoked_at FROM glyph_mcp_tokens WHERE access_token_hash=$1',
    [rotatedHash],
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
  const secondGrant = await issueTokens(busyOwner);
  let limited;
  for (let i = 0; i < 240; i += 1) {
    limited = await mcpRequest(
      busyTokens.access_token,
      1000 + i,
      'tools/call',
      { name: 'nonexistent_tool', arguments: {} },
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

test('one visitor cannot use up the registration limit for another', async () => {
  const register = (forwarded) =>
    appRequest('/register', {
      method: 'POST',
      body: {},
      headers: { 'x-forwarded-for': forwarded },
    });
  const proxies = '10.0.0.1, 10.0.0.2, 10.0.0.3';
  let status;
  for (let attempt = 0; attempt < 21; attempt += 1)
    status = (await register(`198.51.100.${attempt}, 203.0.113.5, ${proxies}`))
      .status;
  // The caller-chosen prefix did not buy a fresh allowance.
  expect(status).toBe(429);
  // Another visitor behind the same proxies keeps a separate allowance.
  expect((await register(`203.0.113.6, ${proxies}`)).status).not.toBe(429);
});
