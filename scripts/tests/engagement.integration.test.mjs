import { afterAll, beforeAll, expect, test } from 'vitest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { serviceHarness } from './helpers/service-harness.mjs';
import { messageFixture, fixtureId } from '../lib/database-fixture.mjs';

let h;
let directory;
let telemetry;
let intelligence;
let classifier;
const saved = {};
const proxies = '10.0.0.1, 10.0.0.2, 10.0.0.3';
const browser = 'Mozilla/5.0 (Windows NT 10.0) Firefox/130.0';

beforeAll(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'glyph-ip-'));
  const file = path.join(directory, 'networks.tsv.gz');
  await writeFile(
    file,
    gzipSync(
      [
        '203.0.113.0\t203.0.113.255\t64500\tZZ\tExample Broadband',
        '198.51.100.0\t198.51.100.255\t16509\tZZ\tAMAZON-02',
        '2001:db8::\t2001:db8::ffff\t64501\tZZ\tExample IPv6 Access',
      ].join('\n'),
    ),
  );
  for (const [name, value] of [
    ['GLYPH_IP_DATABASE', file],
    ['SESSION_SECRET', 'fixture-session-secret-for-tracking-tests'],
    ['GLYPH_ADMIN_EMAILS', 'sender@example.invalid'],
  ]) {
    saved[name] = process.env[name];
    process.env[name] = value;
  }
  h = await serviceHarness();
  telemetry =
    await import('../../artifacts/api-server/src/lib/tracking-telemetry.ts');
  intelligence =
    await import('../../artifacts/api-server/src/lib/ip-intelligence.ts');
  classifier =
    await import('../../artifacts/api-server/src/lib/tracking-classifier.ts');
});

afterAll(async () => {
  await h?.close();
  for (const [name, value] of Object.entries(saved))
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  await rm(directory, { recursive: true, force: true });
});

const signals = (overrides) => ({
  userAgent: browser,
  asn: 64500,
  provider: 'Example Broadband',
  elapsedSeconds: 3600,
  internalRecipients: false,
  internalNetwork: false,
  recentFromAddress: 0,
  ...overrides,
});

test.each([
  [{}, 'LIKELY_HUMAN'],
  [{ userAgent: 'GoogleImageProxy', asn: 15169 }, 'PRIVACY_PROXY'],
  [{ userAgent: 'Mozilla/5.0' }, 'PRIVACY_PROXY'],
  [{ provider: 'PROOFPOINT-ASN' }, 'SECURITY_SCANNER'],
  [{ asn: 8075, elapsedSeconds: 30 }, 'SECURITY_SCANNER'],
  [{ elapsedSeconds: 2 }, 'LIKELY_AUTOMATED'],
  [{ recentFromAddress: 10 }, 'LIKELY_AUTOMATED'],
  [{ internalRecipients: true }, 'SENDER_SELF_OPEN'],
  [{ internalNetwork: true }, 'SENDER_SELF_OPEN'],
  [{ asn: null, provider: null }, 'UNKNOWN'],
])('classifies %o as %s', (overrides, expected) => {
  const result = classifier.classify(signals(overrides));
  expect(result.classification).toBe(expected);
  expect(result.reasons.length).toBeGreaterThan(0);
  expect(result.confidence).toBeGreaterThanOrEqual(0);
  expect(result.confidence).toBeLessThanOrEqual(100);
});

test('IPv4, IPv6 and mapped addresses are parsed, matched and looked up', async () => {
  expect(intelligence.parseAddress('::ffff:203.0.113.7').family).toBe(4);
  expect(intelligence.parseAddress('not-an-address')).toBeNull();
  expect(intelligence.inNetwork('203.0.113.7', '203.0.113.0/24')).toBe(true);
  expect(intelligence.inNetwork('2001:db8::1', '2001:db8::/32')).toBe(true);
  expect(intelligence.inNetwork('2001:db9::1', '2001:db8::/32')).toBe(false);
  expect(intelligence.inNetwork('203.0.113.7', '2001:db8::/32')).toBe(false);
  expect((await intelligence.lookupNetwork('2001:db8::9')).asn).toBe(64501);
  expect(await intelligence.lookupNetwork('192.0.2.1')).toBeNull();
});

async function open(message, client, agent = browser, spoof = '') {
  const response = await h.request(`/t/${message.token}.gif`, {
    headers: {
      'x-forwarded-for': `${spoof}${client}, ${proxies}`,
      'user-agent': agent,
    },
  });
  expect(response.headers.get('content-type')).toBe('image/gif');
  await telemetry.settleEnrichment();
}

const tracked = async (ownerId) => {
  const message = await messageFixture(h.sql, {
    ownerId,
    token: fixtureId().replaceAll('-', '').padStart(48, '0'),
  });
  await h.sql(
    "UPDATE glyph_messages SET sent_at=now() - interval '1 hour' WHERE id=$1",
    [message.id],
  );
  return message;
};

const details = async (message) =>
  (
    await h.sql(
      `SELECT t.*, c.classification, c.duplicate FROM glyph_events e
       JOIN glyph_event_telemetry t ON t.event_id=e.id
       JOIN glyph_event_classifications c ON c.event_id=e.id
       WHERE e.message_id=$1 ORDER BY e.occurred_at, e.id`,
      [message.id],
    )
  ).rows;

test('capture, deduplication, reporting, access, expiry and contact controls', async () => {
  const owner = h.identity();
  const other = h.identity();
  const message = await tracked(owner);
  await open(message, '203.0.113.9', browser, '192.0.2.66, ');
  await open(message, '203.0.113.9');
  const rows = await details(message);
  expect(rows).toHaveLength(2);
  expect(rows.map((row) => row.duplicate)).toEqual([false, true]);
  expect(rows[0]).toMatchObject({
    asn: 64500,
    classification: 'LIKELY_HUMAN',
    network_type: 'other',
  });
  expect(JSON.stringify(rows)).not.toContain('203.0.113.9');
  expect(JSON.stringify(rows)).not.toContain('Firefox');

  const report = async (user) =>
    (await h.request('/engagement', { user })).json();
  const mine = await report(owner);
  expect(mine.metrics).toMatchObject({
    totalPixelRequests: 2,
    uniqueOpenRate: 1,
    estimatedHumanOpenRate: 1,
    duplicateOpens: 1,
  });
  expect(mine.providers).toEqual(['Example Broadband']);
  expect((await report(other)).events).toEqual([]);
  expect((await h.request('/engagement', { session: null })).status).toBe(401);

  const reveal = (user) =>
    h.request(`/engagement/events/${rows[0].event_id}/reveal`, {
      user,
      method: 'POST',
    });
  const shown = await (await reveal(owner)).json();
  // The caller-supplied address in front of the real one was ignored.
  expect(shown).toEqual({ ipAddress: '203.0.113.9', userAgent: browser });

  expect(
    await telemetry.expireRawTrackingData(
      new Date(rows[1].expires_at.getTime() + 1000),
    ),
  ).toBeGreaterThanOrEqual(2);
  expect((await details(message))[0]).toMatchObject({
    ip_ciphertext: null,
    user_agent_ciphertext: null,
    ip_hash: null,
    asn: 64500,
  });

  const post = (url, body) =>
    h.request(url, { user: owner, method: 'POST', body });
  const erased = await post('/engagement/erase', {
    email: 'recipient@example.invalid',
  });
  expect((await erased.json()).eventsCleared).toBe(2);
  expect((await details(message))[0].asn).toBeNull();

  await post('/engagement/opt-outs', {
    email: 'Recipient@example.invalid',
    optedOut: true,
  });
  await open(message, '2001:db8::5');
  expect(await details(message)).toHaveLength(2);
  const log = await h.sql(
    'SELECT action FROM glyph_tracking_access_log WHERE owner_id=$1',
    [owner],
  );
  expect(log.rows.map((row) => row.action).sort()).toEqual([
    'erase_contact',
    'opt_out',
    'reveal',
  ]);
});

test('a failure to save details never loses the open', async () => {
  const message = await tracked(h.identity());
  await h.sql(
    'ALTER TABLE glyph_event_telemetry RENAME TO glyph_event_telemetry_away',
  );
  try {
    await open(message, '2001:db8::5');
  } finally {
    await h.sql(
      'ALTER TABLE glyph_event_telemetry_away RENAME TO glyph_event_telemetry',
    );
  }
  const events = await h.sql(
    "SELECT id FROM glyph_events WHERE message_id=$1 AND type='open'",
    [message.id],
  );
  expect(events.rows).toHaveLength(1);
});
