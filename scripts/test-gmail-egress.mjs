import assert from 'node:assert/strict';
import test from 'node:test';
import { googleOAuthFetch } from '../artifacts/api-server/src/lib/gmail-oauth-config.ts';

const approvedTargets = [
  'https://gmail.googleapis.com/gmail/v1/users/me/profile',
  'https://oauth2.googleapis.com/token',
  'https://www.googleapis.com/calendar/v3/freeBusy',
];

test('Google transport rejects unapproved hosts, ports and credential URLs before fetch', async () => {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return new Response('{}');
  };
  try {
    for (const target of [
      'http://oauth2.googleapis.com/token',
      'https://attacker.example/token',
      'https://gmail.googleapis.com.attacker.example/profile',
      'https://user@gmail.googleapis.com/profile',
      'https://www.googleapis.com:8443/calendar/v3/freeBusy',
    ]) {
      await assert.rejects(
        googleOAuthFetch(target, {}),
        /request target is not allowed/,
      );
    }
    assert.equal(calls, 0);
  } finally {
    globalThis.fetch = original;
  }
});

test('Google transport accepts only the required provider origins without following redirects', async () => {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (target, init) => {
    calls.push({ target: String(target), init });
    return new Response('{}');
  };
  try {
    for (const target of approvedTargets)
      await googleOAuthFetch(target, { method: 'GET' });
    assert.deepEqual(
      calls.map((call) => call.target),
      approvedTargets,
    );
    assert.ok(calls.every((call) => call.init.redirect === 'error'));
    assert.ok(calls.every((call) => call.init.signal instanceof AbortSignal));
  } finally {
    globalThis.fetch = original;
  }
});
