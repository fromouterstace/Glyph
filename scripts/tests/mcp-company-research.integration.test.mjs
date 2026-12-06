import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, test } from 'vitest';
import {
  appRequest,
  approveAuthorization,
  beginAuthorization,
  callback,
  clientId,
  exchangeCode,
  issueTokens,
  mcpRequest,
  ownerTwo,
  pkcePair,
  resource,
  setupMcpTestContext,
  teardownMcpTestContext,
  tokensTwoReadOnly,
} from './helpers/mcp-test-context.mjs';

const researchToolNames = [
  'configure_company_research',
  'list_company_research_jobs',
  'claim_company_research',
  'complete_company_research',
  'fail_company_research',
  'get_company_research',
];

beforeAll(setupMcpTestContext);
afterAll(teardownMcpTestContext);

test('company research tools require explicit new consent and do not escalate existing grants', async () => {
  const previous = await mcpRequest(
    tokensTwoReadOnly.access_token,
    9501,
    'tools/list',
  );
  const previousNames = previous.body.result.tools.map((tool) => tool.name);
  expect(
    previousNames.filter((name) => researchToolNames.includes(name)),
  ).toEqual([]);
  const pending = await beginAuthorization(ownerTwo, randomUUID(), [
    'glyph:read',
    'glyph:company:research',
  ]);
  expect(pending.html).toContain('<code>glyph:company:research</code>');
  expect(pending.html).toContain('save ad-library links');
  expect(pending.html).toContain('cannot send, enroll or delete');
  const tokens = await issueTokens(ownerTwo, [
    'glyph:read',
    'glyph:company:research',
  ]);
  expect(tokens.scope).toContain('glyph:company:research');
  const listing = await mcpRequest(tokens.access_token, 9502, 'tools/list');
  const names = listing.body.result.tools.map((tool) => tool.name);
  expect(
    names.filter((name) => researchToolNames.includes(name)).sort(),
  ).toEqual([...researchToolNames].sort());
  expect(names).not.toContain('request_company_research_reauthorization');
  const configured = await mcpRequest(tokens.access_token, 9503, 'tools/call', {
    name: 'configure_company_research',
    arguments: { enabled: true },
  });
  expect(configured.body.result.isError).not.toBe(true);
  expect(JSON.parse(configured.body.result.content[0].text)).toMatchObject({
    enabled: true,
    baselineComplete: true,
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

test('research reauthorization link requests consent without upgrading the current grant', async () => {
  const callbackUri = 'http://localhost:10222/callback';
  const { verifier, challenge } = pkcePair();
  const response = await mcpRequest(
    tokensTwoReadOnly.access_token,
    9510,
    'tools/call',
    {
      name: 'request_company_research_reauthorization',
      arguments: {
        redirectUri: callbackUri,
        state: randomUUID(),
        codeChallenge: challenge,
      },
    },
  );
  expect(response.body.result.isError).not.toBe(true);
  const result = JSON.parse(response.body.result.content[0].text);
  expect(result.ownerApprovalRequired).toBe(true);
  expect(result.requestedScopes).toContain('glyph:company:research');
  const authorizationUrl = new URL(result.authorizationUrl);
  expect(authorizationUrl.origin).toBe('https://glyph.example');
  expect(authorizationUrl.pathname).toBe('/authorize');
  expect(authorizationUrl.searchParams.get('client_id')).toBe(clientId);
  expect(authorizationUrl.searchParams.get('redirect_uri')).toBe(callbackUri);
  expect(authorizationUrl.searchParams.get('code_challenge')).toBe(challenge);
  expect(authorizationUrl.searchParams.get('code_challenge_method')).toBe(
    'S256',
  );
  expect(authorizationUrl.searchParams.get('resource')).toBe(resource);
  const requestedScopes =
    authorizationUrl.searchParams.get('scope')?.split(' ') ?? [];
  for (const scope of tokensTwoReadOnly.scope.split(' '))
    expect(requestedScopes).toContain(scope);
  expect(requestedScopes).toContain('glyph:company:research');

  const consentPage = await appRequest(
    `${authorizationUrl.pathname}${authorizationUrl.search}`,
    { user: ownerTwo },
  );
  const html = await consentPage.text();
  expect(consentPage.status).toBe(200);
  expect(html).toContain('save ad-library links');
  const pending = {
    cookie: consentPage.headers.get('set-cookie')?.split(';', 1)[0],
    nonce: html.match(/name="nonce" value="([^"]+)"/)?.[1],
  };
  const approved = await approveAuthorization(ownerTwo, pending);
  expect(approved.status).toBe(303);
  const code = new URL(approved.headers.get('location')).searchParams.get(
    'code',
  );
  const tokenResponse = await exchangeCode(code, verifier, callbackUri);
  expect(tokenResponse.status).toBe(200);
  expect((await tokenResponse.json()).scope).toContain(
    'glyph:company:research',
  );
  expect(tokensTwoReadOnly.scope).not.toContain('glyph:company:research');
});

test('research reauthorization link rejects unregistered callbacks and invalid PKCE', async () => {
  const invalidCallback = await mcpRequest(
    tokensTwoReadOnly.access_token,
    9511,
    'tools/call',
    {
      name: 'request_company_research_reauthorization',
      arguments: {
        redirectUri: 'https://attacker.example/collect',
        state: randomUUID(),
        codeChallenge: pkcePair().challenge,
      },
    },
  );
  expect(invalidCallback.body.result.isError).toBe(true);

  const invalidChallenge = await mcpRequest(
    tokensTwoReadOnly.access_token,
    9512,
    'tools/call',
    {
      name: 'request_company_research_reauthorization',
      arguments: {
        redirectUri: callback,
        state: randomUUID(),
        codeChallenge: 'not-a-valid-s256-challenge',
      },
    },
  );
  expect(
    invalidChallenge.body.error ?? invalidChallenge.body.result?.isError,
  ).toBeTruthy();
});
