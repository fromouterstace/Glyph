import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, test } from 'vitest';
import {
  beginAuthorization,
  issueTokens,
  mcpRequest,
  ownerTwo,
  setupMcpTestContext,
  teardownMcpTestContext,
  tokensTwoReadOnly,
} from './helpers/mcp-test-context.mjs';

beforeAll(setupMcpTestContext);
afterAll(teardownMcpTestContext);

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
