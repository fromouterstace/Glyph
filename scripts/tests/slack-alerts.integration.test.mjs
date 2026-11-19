import { afterAll, afterEach, beforeAll, expect, test } from 'vitest';
import {
  serviceHarness,
  edge,
  json,
  defaultProvider,
} from './helpers/service-harness.mjs';
import { fixtureId, messageFixture } from '../lib/database-fixture.mjs';

const oldAdmins = process.env.GLYPH_ADMIN_EMAILS;
process.env.GLYPH_ADMIN_EMAILS = 'admin@example.invalid';
let h, settings, store, worker;
let mode = 'ok';
let posts = [];
function provider(integration, path, init) {
  if (integration !== 'slack') return defaultProvider(integration, path, init);
  if (path === '/auth.test')
    return json({
      ok: true,
      team_id: mode === 'workspace' ? 'other-team' : 'fixture-team',
      team: 'Fixture',
    });
  if (path.startsWith('/conversations.list'))
    return json({
      ok: true,
      channels: [{ id: 'fixture-channel', name: 'ops-sales', is_member: true }],
    });
  if (path.startsWith('/conversations.info'))
    return json({
      ok: true,
      channel: { id: 'fixture-channel', name: 'ops-sales', is_member: true },
    });
  if (path === '/chat.postMessage') {
    posts.push(JSON.parse(init.body));
    if (mode === 'throw') throw new Error('Lost provider response');
    if (mode === 'rate')
      return json({ ok: false }, 429, { 'retry-after': '120' });
    if (mode === 'denied') return json({ ok: false, error: 'not_in_channel' });
    return json({ ok: true, ts: `fixture.${posts.length}` });
  }
  throw new Error(`Unexpected Slack path ${path}`);
}
beforeAll(async () => {
  h = await serviceHarness();
  edge.now = new Date().getTime();
  edge.proxy.mockImplementation(provider);
  edge.getUser.mockImplementation(async (id) => ({
    emailAddresses: [
      {
        emailAddress:
          id === 'non_admin'
            ? 'unprivileged@example.invalid'
            : 'admin@example.invalid',
        verification: { status: 'verified' },
      },
    ],
  }));
  settings =
    await import('../../artifacts/api-server/src/lib/slack-settings.ts');
  store =
    await import('../../artifacts/api-server/src/lib/slack-alert-store.ts');
  worker =
    await import('../../artifacts/api-server/src/lib/slack-alert-worker.ts');
});
afterEach(async () => {
  await h.sql('UPDATE glyph_slack_settings SET enabled=false');
  mode = 'ok';
  posts = [];
});
afterAll(async () => {
  await h?.close();
  if (oldAdmins === undefined) delete process.env.GLYPH_ADMIN_EMAILS;
  else process.env.GLYPH_ADMIN_EMAILS = oldAdmins;
});
async function account() {
  const owner = h.identity();
  await settings.updateSlackSubscription(owner, true);
  await h.sql(
    "UPDATE glyph_slack_settings SET enabled_since=now()-interval '1 hour' WHERE owner_id=$1",
    [owner],
  );
  return owner;
}
async function event(owner, type = 'open', options = {}) {
  const message = await messageFixture(h.sql, {
    ownerId: owner,
    body: 'private-body-not-for-slack',
    ...options.message,
  });
  const id = fixtureId();
  await h.sql(
    `INSERT INTO glyph_events(id,message_id,type,automated,source,fingerprint,occurred_at,url)
    VALUES($1,$2,$3,$4,'Fixture',$1,now()+($5 || ' seconds')::interval,'https://private.invalid/secret')`,
    [
      id,
      message.id,
      type,
      options.automated ?? false,
      String(options.seconds ?? -1),
    ],
  );
  return { id, message };
}
const delivery = async (id) =>
  (await h.sql('SELECT * FROM glyph_slack_deliveries WHERE event_id=$1', [id]))
    .rows[0];

test('Slack routes reject anonymous, non-admin and cross-origin callers before provider writes', async () => {
  expect(
    (await h.request('/slack/test', { user: 'non_admin', method: 'POST' }))
      .status,
  ).toBe(403);
  expect((await h.request('/slack/settings')).status).toBe(401);
  expect(
    (await h.request('/slack/settings', { user: 'non_admin' })).status,
  ).toBe(200);
  expect(
    (
      await h.request('/slack/settings', {
        user: 'non_admin',
        method: 'PUT',
        body: { enabled: true },
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await h.request('/slack/settings', {
        user: 'system_admin',
        method: 'PUT',
        headers: { origin: 'https://evil.invalid' },
        body: { enabled: false },
      })
    ).status,
  ).toBe(403);
  expect(posts).toHaveLength(0);
});
test('Preview cannot enable forwarding and owner fields are not accepted from the client', async () => {
  const state = await h.request('/slack/settings', { user: 'system_admin' });
  expect(state.status).toBe(200);
  expect(state.headers.get('cache-control')).toContain('no-store');
  expect(await state.json()).toMatchObject({
    enabled: false,
    channel: 'ops-sales',
    workerEnabled: false,
  });
  expect(
    (
      await h.request('/slack/settings', {
        user: 'system_admin',
        method: 'PUT',
        body: { enabled: true },
      })
    ).status,
  ).toBe(409);
  expect(
    (
      await h.request('/slack/settings', {
        user: 'system_admin',
        method: 'PUT',
        body: { enabled: false, ownerId: 'victim' },
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await h.sql(
        "SELECT count(*)::int AS n FROM glyph_slack_settings WHERE owner_id='system_admin'",
      )
    ).rows[0].n,
  ).toBe(0);
});
test('synthetic connection tests are labelled and durably limited to one per owner per minute', async () => {
  expect(
    (await h.request('/slack/test', { user: 'system_admin', method: 'POST' }))
      .status,
  ).toBe(200);
  expect(
    (await h.request('/slack/test', { user: 'system_admin', method: 'POST' }))
      .status,
  ).toBe(429);
  expect(posts).toHaveLength(1);
  expect(posts[0].text).toContain('does not enable');
});
test('all four new activity kinds post once, and message bodies, links and mentions are not expanded', async () => {
  const owner = await account();
  const ids = [];
  for (const type of ['sent', 'open', 'click', 'reply'])
    ids.push((await event(owner, type)).id);
  await Promise.all([
    store.enqueueSlackActivity(),
    store.enqueueSlackActivity(),
  ]);
  await Promise.all([worker.runSlackBatch(), worker.runSlackBatch()]);
  await worker.runSlackBatch();
  expect(posts).toHaveLength(4);
  expect(JSON.stringify(posts)).not.toContain('private-body-not-for-slack');
  expect(JSON.stringify(posts)).not.toContain('https://private.invalid/secret');
  for (const post of posts) {
    expect(post.channel).toBe('fixture-channel');
    expect(post.mrkdwn).toBe(false);
    expect(post.unfurl_links).toBe(false);
  }
  for (const id of ids) expect((await delivery(id)).status).toBe('sent');
});
test('old, future, automated, unconfigured and unconfirmed-message events are not forwarded', async () => {
  const owner = await account();
  const old = await event(owner, 'open', { seconds: -7200 });
  const future = await event(owner, 'open', { seconds: 3600 });
  const bot = await event(owner, 'click', { automated: true });
  const other = await event(h.identity(), 'reply');
  const draft = await event(owner, 'open', { message: { status: 'draft' } });
  await worker.runSlackBatch();
  expect(posts).toHaveLength(0);
  for (const row of [old, future, bot, other, draft])
    expect(await delivery(row.id)).toBeUndefined();
});
test('a different owner cannot claim an event, even on the same workspace and channel', async () => {
  const owner = await account();
  const other = await account();
  const row = await event(owner);
  await store.enqueueSlackActivity();
  const pending = await delivery(row.id);
  const shaped = {
    ...pending,
    eventId: pending.event_id,
    consentId: pending.consent_id,
    teamId: pending.team_id,
    channelId: pending.channel_id,
  };
  expect(await store.claimSlackActivity(shaped, other)).toBe(false);
  expect((await delivery(row.id)).status).toBe('pending');
});
test('lost Slack responses become uncertain and never cause an automatic duplicate', async () => {
  const owner = await account();
  const row = await event(owner);
  mode = 'throw';
  await worker.runSlackBatch();
  expect((await delivery(row.id)).status).toBe('uncertain');
  mode = 'ok';
  await worker.runSlackBatch();
  expect(posts).toHaveLength(1);
});
test('only explicit rate-limit rejections retry after a durable backoff', async () => {
  const owner = await account();
  const row = await event(owner);
  mode = 'rate';
  await worker.runSlackBatch();
  const held = await delivery(row.id);
  expect(held.status).toBe('pending');
  expect(new Date(held.next_at).getTime()).toBeGreaterThan(Date.now());
  await worker.runSlackBatch();
  expect(posts).toHaveLength(1);
  mode = 'ok';
  await h.sql(
    "UPDATE glyph_slack_deliveries SET next_at=now()-interval '1 minute' WHERE event_id=$1",
    [row.id],
  );
  await worker.runSlackBatch();
  expect((await delivery(row.id)).status).toBe('sent');
  expect(posts).toHaveLength(2);
});
test('known permission rejections are held instead of silently resent', async () => {
  const owner = await account();
  const row = await event(owner);
  mode = 'denied';
  await worker.runSlackBatch();
  expect((await delivery(row.id)).status).toBe('blocked');
  await worker.runSlackBatch();
  expect(posts).toHaveLength(1);
});
test('disabling and re-enabling rotates consent without replaying the old queue', async () => {
  const owner = await account();
  const row = await event(owner);
  await store.enqueueSlackActivity();
  await settings.updateSlackSubscription(owner, false);
  await settings.updateSlackSubscription(owner, true);
  await worker.runSlackBatch();
  expect((await delivery(row.id)).status).toBe('suppressed');
  expect(posts).toHaveLength(0);
});
test('workspace changes fail closed without consuming a send attempt', async () => {
  const owner = await account();
  const row = await event(owner);
  mode = 'workspace';
  await worker.runSlackBatch();
  const held = await delivery(row.id);
  expect(held.status).toBe('pending');
  expect(held.attempts).toBe(0);
  expect(posts).toHaveLength(0);
  await settings.updateSlackSubscription(owner, false);
  await expect(
    settings.updateSlackSubscription(owner, true),
  ).rejects.toMatchObject({ code: 'destination_changed' });
});
test('stale sending claims survive restarts as uncertain, not sendable', async () => {
  const owner = await account();
  const row = await event(owner);
  await store.enqueueSlackActivity();
  await h.sql(
    "UPDATE glyph_slack_deliveries SET status='sending', attempts=1, updated_at=now()-interval '6 minutes' WHERE event_id=$1",
    [row.id],
  );
  await worker.runSlackBatch();
  expect((await delivery(row.id)).status).toBe('uncertain');
  expect(posts).toHaveLength(0);
});
test('outbox foreign keys and state checks reject orphans and fictional confirmations', async () => {
  await expect(
    h.sql(
      "INSERT INTO glyph_slack_deliveries(event_id,consent_id,team_id,channel_id) VALUES('missing','c','t','c')",
    ),
  ).rejects.toMatchObject({ code: '23503' });
  const owner = await account();
  const row = await event(owner);
  await store.enqueueSlackActivity();
  await expect(
    h.sql("UPDATE glyph_slack_deliveries SET status='sent' WHERE event_id=$1", [
      row.id,
    ]),
  ).rejects.toMatchObject({ code: '23514' });
  await expect(
    h.sql('UPDATE glyph_slack_deliveries SET attempts=9 WHERE event_id=$1', [
      row.id,
    ]),
  ).rejects.toMatchObject({ code: '23514' });
});
test('an account sees only its own delivery counts and Preview never starts the worker', async () => {
  const owner = await account();
  const other = await account();
  await event(owner);
  await worker.runSlackBatch();
  expect((await settings.slackSettingsState(owner)).counts.sent).toBe(1);
  expect(
    (await settings.slackSettingsState(other)).counts.sent,
  ).toBeUndefined();
  posts = [];
  const stop = worker.startSlackAlertWorker();
  stop();
  expect(posts).toHaveLength(0);
});
test('revoked administrators stop forwarding but can still disable their own subscription', async () => {
  await settings.updateSlackSubscription('non_admin', true);
  await h.sql(
    "UPDATE glyph_slack_settings SET enabled_since=now()-interval '1 hour' WHERE owner_id='non_admin'",
  );
  const row = await event('non_admin');
  await worker.runSlackBatch();
  expect((await delivery(row.id)).status).toBe('blocked');
  expect(posts).toHaveLength(0);
  expect(
    (
      await h.request('/slack/settings', {
        user: 'non_admin',
        method: 'PUT',
        body: { enabled: false },
      })
    ).status,
  ).toBe(200);
  expect((await settings.slackSettingsState('non_admin')).enabled).toBe(false);
});
test('classification is checked again after enqueue, before any provider write', async () => {
  const owner = await account();
  const row = await event(owner);
  await store.enqueueSlackActivity();
  await h.sql('UPDATE glyph_events SET automated=true WHERE id=$1', [row.id]);
  await worker.runSlackBatch();
  expect((await delivery(row.id)).status).toBe('suppressed');
  expect(posts).toHaveLength(0);
});
test('untrusted subjects cannot introduce Slack mention markup or control characters', async () => {
  const { slackActivityText } =
    await import('../../artifacts/api-server/src/lib/slack-policy.ts');
  const text = slackActivityText(
    { type: 'click', occurredAt: new Date() },
    {
      subject: '<!channel>\u0000<@U123>&',
      recipientEmail: 'recipient@example.invalid',
    },
  );
  expect(text).toContain('&lt;!channel&gt; &lt;@U123&gt;&amp;');
  expect(text).not.toContain('\u0000');
  expect(text).not.toContain('<!channel>');
});
