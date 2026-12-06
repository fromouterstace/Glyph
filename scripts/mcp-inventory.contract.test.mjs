import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { assertRunnerInventory } from './lib/composer-test-inventory.mjs';
import {
  assertRequiredTestTitles,
  registeredTestTitles,
} from './lib/suite-declarations.mjs';

async function source(path) {
  return readFile(new URL(path, import.meta.url), 'utf8');
}

async function requireTitles(path, required) {
  const titles = registeredTestTitles(await source(path));
  assertRequiredTestTitles(titles, required);
  for (const omitted of required)
    assert.throws(
      () =>
        assertRequiredTestTitles(
          titles.filter((title) => !title.startsWith(omitted)),
          required,
        ),
      (error) => error.message.includes(omitted),
    );
}

test('MCP integration inventory pins auth, shared reads, scope and paging boundaries', async () => {
  await requireTitles('./tests/mcp-oauth.integration.test.mjs', [
    'discovery, registration limits',
    'MCP sign-in return stays same-origin',
    'PKCE consent binds users',
    'Frevana defaults include research',
    'new grants expose draft tools',
    'refresh rotates stored hashes',
    'tool bursts do not block connection discovery',
  ]);
  await requireTitles('./tests/mcp-shared-reads.integration.test.mjs', [
    'Streamable HTTP initializes',
    'MCP bounds wide objects and arrays',
    'MCP refuses otherwise valid tokens',
    'Shared MCP business reads',
    'MCP enrollee reads expose only shared identity',
    'MCP enrollee pages stay bounded',
    'shared contact identities are readable',
    'MCP activity reads stay account-bound',
    'MCP booked-meeting reads match guest email',
    'Library reads exclude private attachments',
    'MCP refuses deletion requests',
  ]);
  await requireTitles('./tests/mcp-company-research.integration.test.mjs', [
    'company research tools require explicit new consent',
    'research reauthorization link requests consent',
    'research reauthorization link rejects unregistered callbacks',
  ]);
  await requireTitles('./tests/mcp-oauth.browser.e2e.test.mjs', [
    'browser completes MCP consent',
  ]);
});

test('MCP security, HTTP and smoke checks remain named regression cases', async () => {
  await requireTitles('./mcp-security.contract.test.mjs', [
    'MCP source guard rejects direct record or file deletion patterns',
  ]);
  await requireTitles('./test-mcp-http.mjs', [
    'MCP metadata publishes PKCE endpoints',
    'MCP HTTP challenges anonymous and forged identity requests',
    'MCP OAuth smoke preserves the sign-in return',
  ]);
  await requireTitles('./test-smoke-checks.mjs', [
    'MCP smoke discovers scopes and rejects anonymous requests',
    'MCP smoke fails when discovery omits the enrollee-read scope',
    'MCP smoke fails when an anonymous request is accepted',
  ]);
});

test('MCP unit, contract, database and HTTP suites stay wired into named runners', async () => {
  const scripts = JSON.parse(await source('./package.json')).scripts;
  assertRunnerInventory(scripts);
  assert.match(scripts['test:mcp'], /mcp-oauth\.browser\.e2e\.test\.mjs/);
});

test('MCP OAuth paths stay routed to the API in release runtime checks', async () => {
  const [artifact, proxy] = await Promise.all([
    source('../artifacts/api-server/.replit-artifact/artifact.toml'),
    source('./lib/api-proxy-routes.mjs'),
  ]);
  const paths = artifact.match(/paths = \[([^\]]+)\]/)?.[1] ?? '';
  for (const path of [
    '/authorize',
    '/token',
    '/register',
    '/revoke',
    '/.well-known',
  ]) {
    assert.ok(paths.includes(`"${path}"`), `API artifact omits ${path}`);
    assert.ok(proxy.includes(`'${path}`), `Runtime proxy omits ${path}`);
  }
});
