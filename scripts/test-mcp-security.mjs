import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isAllowedMcpRedirectUri,
  mcpRedirectUriMatches,
} from '../artifacts/api-server/src/lib/mcp-oauth-policy.ts';
import { BoundedWindowRateLimit } from '../artifacts/api-server/src/lib/mcp-rate-limit.ts';

test('MCP redirects accept only the exact Claude and loopback callbacks', () => {
  for (const uri of [
    'https://claude.ai/api/mcp/auth_callback',
    'http://localhost/callback',
    'http://127.0.0.1:3118/callback',
  ])
    assert.equal(isAllowedMcpRedirectUri(uri), true);
  for (const uri of [
    'not a URI',
    'https://claude.ai.evil.example/api/mcp/auth_callback',
    'https://claude.ai/api/mcp/auth_callback?next=evil',
    'https://claude.ai/api/mcp/auth_callback#fragment',
    'https://user@claude.ai/api/mcp/auth_callback',
    'https://user:pass@claude.ai/api/mcp/auth_callback',
    'https://claude.ai/other',
    'http://localhost/other',
    'http://example.com/callback',
  ])
    assert.equal(isAllowedMcpRedirectUri(uri), false);
});

test('MCP redirect matching relaxes only a loopback port', () => {
  assert.equal(
    mcpRedirectUriMatches(
      'https://claude.ai/api/mcp/auth_callback',
      'https://claude.ai/api/mcp/auth_callback',
    ),
    true,
  );
  assert.equal(
    mcpRedirectUriMatches(
      'http://localhost:3118/callback',
      'http://localhost/callback',
    ),
    true,
  );
  assert.equal(
    mcpRedirectUriMatches(
      'http://127.0.0.1:3118/callback',
      'http://localhost/callback',
    ),
    false,
  );
  assert.equal(
    mcpRedirectUriMatches('not a URI', 'http://localhost/callback'),
    false,
  );
  assert.equal(
    mcpRedirectUriMatches('http://localhost/callback', 'http://evil/callback'),
    false,
  );
});

test('MCP rate limits enforce a fixed window and reset after expiry', () => {
  const limiter = new BoundedWindowRateLimit(2, 1_000, 2);
  assert.equal(limiter.take('user', 100), true);
  assert.equal(limiter.take('user', 101), true);
  assert.equal(limiter.take('user', 102), false);
  assert.equal(limiter.take('user', 1_100), true);
});

test('MCP rate limits evict the oldest key, including an empty key', () => {
  const limiter = new BoundedWindowRateLimit(1, 1_000, 1);
  assert.equal(limiter.take('', 0), true);
  assert.equal(limiter.take('next', 1), true);
  assert.equal(limiter.take('', 2), true);
});

test('MCP rate limits prune expired keys before evicting active ones', () => {
  const limiter = new BoundedWindowRateLimit(1, 1_000, 1);
  assert.equal(limiter.take('old', 0), true);
  assert.equal(limiter.take('new', 1_000), true);
  assert.equal(limiter.take('new', 1_001), false);
});
