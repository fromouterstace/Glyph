import test from 'node:test';
import assert from 'node:assert/strict';
import {
  flushNotices,
  logDetails,
  observeLog,
} from '../artifacts/api-server/src/lib/operator-notices.ts';
import { observeResponse } from '../artifacts/api-server/src/lib/security-monitor.ts';

const names = ['SECURITY', 'LOGINS', 'ALERTS', 'LOGS'];
const variables = names.map((name) => `DISCORD_GLYPH_${name}_WEBHOOK`);

async function captured(t, production, act) {
  const saved = [...variables, 'NODE_ENV'].map((name) => [
    name,
    process.env[name],
  ]);
  t.after(() => {
    for (const [name, value] of saved)
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
  });
  process.env.NODE_ENV = production ? 'production' : 'development';
  variables.forEach((name, index) => {
    process.env[name] = `https://discord.com/api/webhooks/${index}/token`;
  });
  const posts = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    posts.push([String(url), JSON.parse(options.body)]);
    return new Response(null, { status: 204 });
  });
  act();
  await flushNotices();
  return (name) =>
    posts
      .filter(([url]) => url.includes(`/webhooks/${names.indexOf(name)}/`))
      .map(([, body]) => body);
}

const request = (overrides) => ({
  method: 'GET',
  url: '/api/glyph/messages',
  status: 200,
  ip: '203.0.113.77',
  forwarded: 'a, b, c, d',
  userAgent: 'curl`/8',
  ...overrides,
});

test('security events carry full detail without tokens or queries', async (t) => {
  const token = 'a1'.repeat(24);
  const posts = await captured(t, true, () => {
    for (let i = 0; i < 3; i += 1)
      observeResponse(
        request({ status: 500, url: `/api/glyph/l/${token}?q=secret` }),
      );
    observeResponse(request({ forwarded: '192.0.2.1, a, b, c, d' }));
    for (let i = 0; i < 25; i += 1) observeResponse(request({ status: 401 }));
  });
  const [security] = posts('SECURITY');
  const [embed] = security.embeds;
  assert.match(embed.title, /^\[HIGH\] 5 security events/);
  assert.match(embed.description, /redacted.* → 500[\s\S]*\(×3\)/);
  assert.match(embed.description, /ip_spoofing.*192\.0\.2\.1/);
  assert.equal(embed.description.match(/credential_probing/g).length, 1);
  const fields = Object.fromEntries(embed.fields.map((f) => [f.name, f.value]));
  assert.equal(fields.IPv4, '203.0.113.77');
  assert.equal(fields.Environment, 'production');
  const everything = JSON.stringify(posts('SECURITY'));
  assert.ok(!everything.includes(token));
  assert.doesNotMatch(everything, /q=secret/);
  assert.deepEqual(security.allowed_mentions, { parse: [] });
});

test('logs carry primitive fields; lost data also raises alerts', async (t) => {
  const posts = await captured(t, true, () => {
    observeLog(30, 'request completed');
    observeLog(40, 'Request body rejected', { outcome: 'too_large' });
    observeLog(40, 'Pixel signal could not be recorded');
    observeLog(50, 'An idle database connection failed');
  });
  const text = (name) => JSON.stringify(posts(name));
  assert.match(text('ALERTS'), /could not be recorded.*idle database/);
  assert.doesNotMatch(text('ALERTS'), /body rejected/);
  assert.match(text('LOGS'), /outcome=too_large/);
  assert.doesNotMatch(text('LOGS'), /request completed/);
  assert.deepEqual(
    logDetails({ pid: 1, err: { message: 'secret' }, res: { statusCode: 5 } }),
    ['res.statusCode=5'],
  );
});

test('preview never posts', async (t) => {
  const posts = await captured(t, false, () =>
    observeResponse(request({ status: 500 })),
  );
  assert.deepEqual(posts('SECURITY'), []);
});
