import { afterAll, afterEach, beforeAll, expect, test } from 'vitest';
import { serviceHarness, edge } from './helpers/service-harness.mjs';
import { messageFixture } from '../lib/database-fixture.mjs';

const originalNodeEnv = process.env.NODE_ENV;
const originalWebhook = process.env.DISCORD_GLYPH_CHANNEL_WEBHOOK;
const originalFetch = globalThis.fetch;
const webhook = 'https://discord.com/api/webhooks/1234567890/fixture_token';
let h;
let recordSignal;
let recordReplies;
let worker;
let mode = 'ok';
let posts = [];

globalThis.fetch = async (input, init) => {
  const target = String(input);
  if (target.startsWith('http://127.0.0.1:')) return originalFetch(input, init);
  posts.push({ url: target, body: JSON.parse(init.body) });
  if (mode === 'throw') throw new Error('simulated lost response');
  if (mode === 'rate')
    return new Response(null, {
      status: 429,
      headers: { 'retry-after': '2' },
    });
  if (mode === 'server-error') return new Response(null, { status: 503 });
  return new Response(null, { status: 204 });
};

beforeAll(async () => {
  process.env.NODE_ENV = 'test';
  h = await serviceHarness();
  edge.now = new Date().getTime();
  process.env.NODE_ENV = 'production';
  process.env.DISCORD_GLYPH_CHANNEL_WEBHOOK = webhook;
  ({ recordSignal } =
    await import('../../artifacts/api-server/src/routes/glyph-tracking.ts'));
  ({ recordReplies } =
    await import('../../artifacts/api-server/src/lib/gmail-replies.ts'));
  worker =
    await import('../../artifacts/api-server/src/lib/discord-alert-worker.ts');
});

afterEach(async () => {
  mode = 'ok';
  posts = [];
  await h.sql('TRUNCATE glyph_discord_deliveries');
});

afterAll(async () => {
  await h?.close();
  globalThis.fetch = originalFetch;
  if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = originalNodeEnv;
  if (originalWebhook === undefined)
    delete process.env.DISCORD_GLYPH_CHANNEL_WEBHOOK;
  else process.env.DISCORD_GLYPH_CHANNEL_WEBHOOK = originalWebhook;
});

async function eventMessage(ownerId, status = 'sent') {
  return messageFixture(h.sql, { ownerId, status });
}

test('new pixel, link, and matched-reply events queue and post for every account', async () => {
  const ownerA = h.identity();
  const ownerB = h.identity();
  const messageA = await eventMessage(ownerA);
  const messageB = await eventMessage(ownerB);
  await recordSignal(messageA.id, 'open', 'browser', null);
  await recordSignal(
    messageA.id,
    'click',
    'browser',
    'https://private.invalid/path?code=query-secret',
  );
  const storedReply = await eventMessage(ownerB);
  await h.sql('UPDATE glyph_messages SET gmail_id=$2 WHERE id=$1', [
    storedReply.id,
    'reply-fixture',
  ]);
  const receivedAt = edge.now;
  expect(
    await recordReplies(
      [
        {
          id: 'reply-fixture',
          internalDate: String(receivedAt),
          payload: {
            headers: [
              { name: 'From', value: 'recipient@example.invalid' },
              { name: 'To', value: 'sender@example.invalid' },
              {
                name: 'In-Reply-To',
                value: `<${messageB.id}@example.invalid>`,
              },
            ],
          },
        },
      ],
      [
        {
          id: messageB.id,
          rfcMessageId: `<${messageB.id}@example.invalid>`,
          recipientEmail: 'recipient@example.invalid',
          sentAt: new Date(receivedAt - 60_000),
        },
      ],
      {
        identity: 'fixture-mailbox',
        replyIdentity: 'fixture-reply-identity',
        email: 'sender@example.invalid',
      },
      ownerB,
    ),
  ).toBe(1);
  await Promise.all([worker.runDiscordBatch(), worker.runDiscordBatch()]);
  expect(posts).toHaveLength(3);
  const described = posts.map(({ body }) => body.embeds[0].description);
  expect(described.join('\n')).toMatch(
    /pixel-load signal|tracked-link request|matched a reply/,
  );
  // The app owner asked for recipients, subject and link destination.
  for (const description of described) {
    expect(description).toContain('recipient@example.invalid');
    expect(description).toContain('Fixture subject');
  }
  expect(described.join('\n')).toContain('https://private.invalid/path');
  expect(
    posts.every(({ body }) => body.allowed_mentions.parse.length === 0),
  ).toBe(true);
  const payloads = JSON.stringify(posts.map(({ body }) => body));
  for (const privateValue of [
    'Fixture body',
    'query-secret',
    messageA.token,
    'fixture_token',
  ])
    expect(payloads).not.toContain(privateValue);
  const saved = await h.sql(
    'SELECT status, count(*)::int AS count FROM glyph_discord_deliveries GROUP BY status',
  );
  expect(saved.rows).toEqual([{ status: 'sent', count: 3 }]);
});

test('automated signals and activity on unconfirmed messages are not posted', async () => {
  const owner = h.identity();
  const sent = await eventMessage(owner);
  const uncertain = await eventMessage(owner, 'uncertain');
  await recordSignal(sent.id, 'open', 'bot scanner', null);
  await recordSignal(uncertain.id, 'click', 'browser', null);
  const [{ count }] = (
    await h.sql('SELECT count(*)::int AS count FROM glyph_discord_deliveries')
  ).rows;
  expect(count).toBe(1);
  await worker.runDiscordBatch();
  expect(posts).toHaveLength(0);
  await h.sql("UPDATE glyph_messages SET status='failed' WHERE id=$1", [
    uncertain.id,
  ]);
  await h.sql(
    "UPDATE glyph_discord_deliveries SET next_at=now()-interval '1 second'",
  );
  await worker.runDiscordBatch();
  const [suppressed] = (
    await h.sql('SELECT status FROM glyph_discord_deliveries')
  ).rows;
  expect(suppressed.status).toBe('suppressed');
});

test('explicit 429 rejections retry within bounds; uncertain posts never retry', async () => {
  const owner = h.identity();
  const message = await eventMessage(owner);
  await recordSignal(message.id, 'click', 'browser', null);
  mode = 'rate';
  await worker.runDiscordBatch();
  const [pending] = (
    await h.sql('SELECT status, attempts FROM glyph_discord_deliveries')
  ).rows;
  expect(pending).toMatchObject({ status: 'pending', attempts: 1 });
  await h.sql(
    "UPDATE glyph_discord_deliveries SET next_at=now()-interval '1 second'",
  );
  mode = 'throw';
  await worker.runDiscordBatch();
  const [uncertain] = (
    await h.sql('SELECT status, attempts FROM glyph_discord_deliveries')
  ).rows;
  expect(uncertain).toMatchObject({ status: 'uncertain', attempts: 2 });
  await worker.runDiscordBatch();
  expect(posts).toHaveLength(2);
});

test('explicit rate-limit retries stop after three submissions', async () => {
  const owner = h.identity();
  const message = await eventMessage(owner);
  await recordSignal(message.id, 'click', 'browser', null);
  mode = 'rate';
  for (let attempt = 1; attempt <= 3; attempt++) {
    if (attempt > 1)
      await h.sql(
        "UPDATE glyph_discord_deliveries SET next_at=now()-interval '1 second'",
      );
    await worker.runDiscordBatch();
  }
  const [blocked] = (
    await h.sql('SELECT status, attempts FROM glyph_discord_deliveries')
  ).rows;
  expect(blocked).toMatchObject({ status: 'blocked', attempts: 3 });
  await worker.runDiscordBatch();
  expect(posts).toHaveLength(3);
});

test('invalid webhook configuration fails closed without exposing its value', async () => {
  process.env.DISCORD_GLYPH_CHANNEL_WEBHOOK =
    'https://attacker.invalid/api/webhooks/123/token';
  const provider =
    await import('../../artifacts/api-server/src/lib/discord-provider.ts');
  expect(provider.discordWebhookUrl()).toBeNull();
  await worker.runDiscordBatch();
  expect(posts).toHaveLength(0);
  process.env.DISCORD_GLYPH_CHANNEL_WEBHOOK =
    'https://discord.com:8443/api/webhooks/1234567890/fixture_token';
  expect(provider.discordWebhookUrl()).toBeNull();
  process.env.DISCORD_GLYPH_CHANNEL_WEBHOOK = webhook;
});

test('a failing Discord queue never discards the recorded signal', async () => {
  const message = await eventMessage(h.identity());
  await h.sql('ALTER TABLE glyph_discord_deliveries RENAME TO discord_gone');
  try {
    expect(await recordSignal(message.id, 'open', 'browser', null)).toBe(true);
    const events = await h.sql(
      'SELECT type FROM glyph_events WHERE message_id=$1',
      [message.id],
    );
    expect(events.rows).toEqual([{ type: 'open' }]);
  } finally {
    await h.sql('ALTER TABLE discord_gone RENAME TO glyph_discord_deliveries');
  }
});
