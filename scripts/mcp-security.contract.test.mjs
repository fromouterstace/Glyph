import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isAllowedMcpRedirectUri,
  mcpRedirectUriMatches,
} from '../artifacts/api-server/src/lib/mcp-oauth-policy.ts';
import { BoundedWindowRateLimit } from '../artifacts/api-server/src/lib/mcp-rate-limit.ts';

test('OAuth clients can redirect only to Claude or exact loopback callback paths', () => {
  assert.equal(
    isAllowedMcpRedirectUri('https://claude.ai/api/mcp/auth_callback'),
    true,
  );
  assert.equal(isAllowedMcpRedirectUri('http://localhost/callback'), true);
  assert.equal(isAllowedMcpRedirectUri('http://127.0.0.1:3118/callback'), true);
  assert.equal(isAllowedMcpRedirectUri('https://evil.example/callback'), false);
  assert.equal(
    isAllowedMcpRedirectUri(
      'https://claude.ai.evil.example/api/mcp/auth_callback',
    ),
    false,
  );
  assert.equal(
    isAllowedMcpRedirectUri(
      'https://claude.ai/api/mcp/auth_callback?next=evil',
    ),
    false,
  );
});

test('loopback callback matching relaxes only the port', () => {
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
    mcpRedirectUriMatches(
      'http://localhost:3118/other',
      'http://localhost/callback',
    ),
    false,
  );
});

test('request limiter bounds per-user windows and expires old entries', () => {
  const limiter = new BoundedWindowRateLimit(2, 1_000, 2);
  assert.equal(limiter.take('one', 100), true);
  assert.equal(limiter.take('one', 101), true);
  assert.equal(limiter.take('one', 102), false);
  assert.equal(limiter.take('two', 103), true);
  assert.equal(limiter.take('three', 104), true);
  assert.equal(limiter.take('one', 1_101), true);
});
