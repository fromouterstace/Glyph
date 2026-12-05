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
const id = (prefix, n = 1) => prefix + String(n).padStart(12, '0') + 'AAA';
let h, settings, store, worker, providerModule;
let mode = 'contact';
let posts = [];
let calls = [];
let org = id('00D');
const records = (rows, extra = {}) =>
  json({ records: rows, done: true, ...extra });
function provider(integration, path, init) {
  if (integration !== 'salesforce')
    return defaultProvider(integration, path, init);
  calls.push(path);
  if (mode === 'offline') throw new Error('Provider unavailable');
  if (
    path === '/services/oauth2/userinfo' &&
    mode === 'revokeDuringIdentity' &&
    calls.filter((p) => p === path).length === 2
  )
    return h
      .sql('UPDATE glyph_salesforce_settings SET enabled=false')
      .then(() => json({ organization_id: org, user_id: id('005') }));
  if (path === '/services/oauth2/userinfo')
    return json({ organization_id: org, user_id: id('005') });
  if (path.endsWith('/Task/describe'))
    return json({
      createable: true,
      fields: ['WhoId', 'WhatId', 'Subject', 'Description', 'Status'].map(
        (name) => ({
          name,
          createable: true,
          ...(name === 'Status'
            ? { picklistValues: [{ active: true, value: 'Completed' }] }
            : {}),
        }),
      ),
    });
  if (path.includes('/query?')) return queryResult(path);
  if (path === '/services/data/v66.0/query/page-2')
    return records([{ OpportunityId: id('006', 2) }]);
  if (path.endsWith('/sobjects/Task')) return createTask(init);
  throw new Error(`Unexpected Salesforce path ${path}`);
}

function createTask(init) {
  posts.push(JSON.parse(init.body));
  if (mode === 'lost') throw new Error('Response lost after acceptance');
  if (mode === 'denied') return json([{ errorCode: 'DENIED' }], 403);
  if (mode === 'rateSecond' && posts.length === 2)
    return json([], 429, { 'retry-after': '120' });
  if (mode === 'malformed') return json({ success: true });
  return json({ success: true, id: id('00T', posts.length) });
}
function queryResult(path) {
  const q = new URL(path, 'https://unused.invalid').searchParams.get('q');
  if (q.includes('FROM Contact'))
    return records(
      mode === 'lead' || mode === 'missing'
        ? []
        : mode === 'ambiguous'
          ? [{ Id: id('003') }, { Id: id('003', 2) }]
          : [{ Id: id('003') }],
    );
  if (q.includes('FROM Lead'))
    return records(mode === 'lead' ? [{ Id: id('00Q') }] : []);
  if (q.includes('FROM OpportunityContactRole')) {
    if (mode === 'pagination')
      return records([{ OpportunityId: id('006') }], {
        done: false,
        nextRecordsUrl: '/services/data/v66.0/query/page-2',
      });
    return records(
      mode === 'contactOnly'
        ? []
        : [{ OpportunityId: id('006') }, { OpportunityId: id('006', 2) }],
    );
  }
  if (q.includes('FROM Opportunity'))
    return records(mode === 'contactOnly' ? [] : [{ Id: id('006') }]);
  throw new Error(`Unexpected Salesforce query ${q}`);
}
beforeAll(async () => {
  h = await serviceHarness();
  edge.now = Date.now();
  edge.proxy.mockImplementation(provider);
  edge.getUser.mockImplementation(async (owner) => ({
    emailAddresses: [
      {
        emailAddress:
          owner === 'non_admin'
            ? 'unprivileged@example.invalid'
            : 'admin@example.invalid',
        verification: { status: 'verified' },
      },
    ],
  }));
  settings =
    await import('../../artifacts/api-server/src/lib/salesforce-settings.ts');
  store =
    await import('../../artifacts/api-server/src/lib/salesforce-store.ts');
  worker =
    await import('../../artifacts/api-server/src/lib/salesforce-worker.ts');
  providerModule =
    await import('../../artifacts/api-server/src/lib/salesforce-provider.ts');
});
afterEach(async () => {
  await h.sql(
    'TRUNCATE glyph_salesforce_deliveries,glyph_salesforce_settings,glyph_salesforce_crm_sync',
  );
  mode = 'contact';
  posts = [];
  calls = [];
  org = id('00D');
});
afterAll(async () => {
  await h?.close();
  if (oldAdmins === undefined) delete process.env.GLYPH_ADMIN_EMAILS;
  else process.env.GLYPH_ADMIN_EMAILS = oldAdmins;
});
async function account(owner = h.identity()) {
  await settings.updateSalesforceSubscription(owner, true);
  await h.sql(
    "UPDATE glyph_salesforce_settings SET enabled_since=now()-interval '1 hour' WHERE owner_id=$1",
    [owner],
  );
  return owner;
}
async function event(owner, type = 'open', options = {}) {
  edge.now = new Date().getTime();
  const message = await messageFixture(h.sql, {
    ownerId: owner,
    ...options.message,
  });
  const eventId = fixtureId();
  await h.sql(
    `INSERT INTO glyph_events(id,message_id,type,source,fingerprint,automated,occurred_at,url)
    VALUES($1,$2,$3,'Fixture',$1,$4,now()+($5 || ' seconds')::interval,'https://private.invalid/secret')`,
    [
      eventId,
      message.id,
      type,
      options.automated ?? false,
      String(options.seconds ?? -1),
    ],
  );
  return eventId;
}
async function delivery(eventId) {
  return (
    await h.sql('SELECT * FROM glyph_salesforce_deliveries WHERE event_id=$1', [
      eventId,
    ])
  ).rows[0];
}
test('anonymous, non-admin, cross-origin, forged owner and sessionless access is denied', async () => {
  expect((await h.request('/salesforce/settings')).status).toBe(401);
  expect(
    (await h.request('/salesforce/settings', { user: 'non_admin' })).status,
  ).toBe(200);
  expect(
    (
      await h.request('/salesforce/verify', {
        user: 'non_admin',
        method: 'POST',
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await h.request('/salesforce/verify', {
        user: 'system_admin',
        session: null,
        method: 'POST',
      })
    ).status,
  ).toBe(401);
  expect(
    (
      await h.request('/salesforce/verify', {
        user: 'system_admin',
        method: 'POST',
        headers: { origin: 'https://evil.invalid' },
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await h.request('/salesforce/settings', {
        user: 'system_admin',
        method: 'PUT',
        body: { enabled: false, ownerId: 'other' },
      })
    ).status,
  ).toBe(400);
  expect(posts).toHaveLength(0);
});
test('connection verification is read-only and Preview cannot activate exports', async () => {
  expect(
    (
      await h.request('/salesforce/verify', {
        user: 'system_admin',
        method: 'POST',
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await h.request('/salesforce/settings', {
        user: 'system_admin',
        method: 'PUT',
        body: { enabled: true },
      })
    ).status,
  ).toBe(409);
  expect(posts).toHaveLength(0);
});
test('one contact logs each event to ALL distinct linked opportunities, never duplicates on another pass', async () => {
  const owner = await account();
  for (const type of ['sent', 'open', 'click', 'reply'])
    await event(owner, type);
  await worker.runSalesforceBatch();
  expect(posts).toHaveLength(8);
  expect(new Set(posts.map((p) => p.WhatId))).toEqual(
    new Set([id('006'), id('006', 2)]),
  );
  expect(
    posts.every((p) => p.WhoId === id('003') && p.Status === 'Completed'),
  ).toBe(true);
  expect(posts.find((p) => p.Subject.includes('Pixel'))?.Description).toContain(
    'not proof',
  );
  expect(JSON.stringify(posts)).not.toContain('private.invalid');
  expect(JSON.stringify(posts)).not.toContain('Fixture body');
  await worker.runSalesforceBatch();
  expect(posts).toHaveLength(8);
  expect((await settings.salesforceSettingsState(owner)).counts.sent).toBe(4);
});
test('Lead activities have WhoId only and Contact without opportunities stays on Contact', async () => {
  mode = 'lead';
  expect(
    await providerModule.findSalesforceTargets('poc@example.invalid'),
  ).toEqual([{ whoId: id('00Q'), whatId: null }]);
  const owner = await account();
  await event(owner);
  await worker.runSalesforceBatch();
  expect(posts[0].WhoId).toBe(id('00Q'));
  expect(posts[0]).not.toHaveProperty('WhatId');
  mode = 'contactOnly';
  expect(
    await providerModule.findSalesforceTargets('poc@example.invalid'),
  ).toEqual([{ whoId: id('003'), whatId: null }]);
});
test('pagination is completed before all-opportunity targets are snapshotted', async () => {
  mode = 'pagination';
  const targets = await providerModule.findSalesforceTargets(
    "o'hara@example.invalid",
  );
  expect(targets).toHaveLength(2);
  expect(calls).toContain('/services/data/v66.0/query/page-2');
  expect(
    decodeURIComponent(calls.find((p) => p.includes('FROM%20Contact'))),
  ).toContain("o\\'hara");
});
test('ambiguous recipient is held and unmatched recipient is visible without creating a Lead', async () => {
  const owner = await account();
  mode = 'ambiguous';
  const ambiguous = await event(owner);
  await worker.runSalesforceBatch();
  expect((await delivery(ambiguous)).error_code).toBe('ambiguous_recipient');
  mode = 'missing';
  const missing = await event(owner);
  await worker.runSalesforceBatch();
  expect((await delivery(missing)).status).toBe('unmatched');
  expect(posts).toHaveLength(0);
});
test('lost write confirmations and malformed confirmations are held, never retried', async () => {
  const owner = await account();
  for (const state of ['lost', 'malformed']) {
    mode = state;
    const eventId = await event(owner);
    await worker.runSalesforceBatch();
    expect((await delivery(eventId)).status).toBe('uncertain');
  }
  expect(posts).toHaveLength(2);
  mode = 'contact';
  await worker.runSalesforceBatch();
  expect(posts).toHaveLength(2);
});
test('partial all-opportunity rate limiting retries only the unconfirmed destination', async () => {
  const owner = await account();
  const eventId = await event(owner);
  mode = 'rateSecond';
  await worker.runSalesforceBatch();
  expect((await delivery(eventId)).status).toBe('pending');
  expect((await delivery(eventId)).attempts).toBe(0);
  expect(
    (await delivery(eventId)).targets.filter((t) => t.taskId),
  ).toHaveLength(1);
  mode = 'contact';
  edge.now += 120_001;
  await h.sql(
    "UPDATE glyph_salesforce_deliveries SET next_at=now()-interval '1 second'",
  );
  await worker.runSalesforceBatch();
  expect(posts).toHaveLength(3);
  expect(posts.filter((p) => p.WhatId === id('006'))).toHaveLength(1);
  expect((await delivery(eventId)).status).toBe('sent');
});
test('opt-out works through provider outage and blocks already queued activity', async () => {
  const owner = await account();
  const eventId = await event(owner);
  await store.enqueueSalesforceActivity();
  mode = 'offline';
  expect(
    (
      await h.request('/salesforce/settings', {
        user: owner,
        method: 'PUT',
        body: { enabled: false },
      })
    ).status,
  ).toBe(200);
  await worker.runSalesforceBatch();
  expect((await delivery(eventId)).status).toBe('suppressed');
  expect(posts).toHaveLength(0);
});
test('reconnecting another organization or losing admin access blocks outbound writes', async () => {
  const owner = await account();
  const eventId = await event(owner);
  org = id('00D', 2);
  await worker.runSalesforceBatch();
  expect((await delivery(eventId)).error_code).toBe('connection_changed');
  org = id('00D');
  const other = await account('non_admin');
  const forbidden = await event(other);
  await worker.runSalesforceBatch();
  expect((await delivery(forbidden)).error_code).toBe('admin_access_required');
  expect(posts).toHaveLength(0);
});
test('future, automated, historical, unsent and non-consenting-owner activity is excluded', async () => {
  const owner = await account();
  await event(owner, 'open', { automated: true });
  await event(owner, 'open', { seconds: 86400 });
  await event(owner, 'open', { seconds: -86400 });
  await event(owner, 'open', { message: { status: 'draft' } });
  await event(h.identity());
  await worker.runSalesforceBatch();
  expect(posts).toHaveLength(0);
});
test('claims are single-winner and interrupted claimed events are held after restart', async () => {
  const owner = await account();
  const eventId = await event(owner);
  await store.enqueueSalesforceActivity();
  const row = await delivery(eventId);
  const pending = (await store.pendingSalesforceActivity())[0].delivery;
  expect(row.status).toBe('pending');
  const claims = await Promise.all([
    store.claimSalesforceActivity(pending, owner),
    store.claimSalesforceActivity(pending, owner),
  ]);
  expect(claims.filter(Boolean)).toHaveLength(1);
  await h.sql(
    "UPDATE glyph_salesforce_deliveries SET updated_at=now()-interval '11 minutes'",
  );
  await store.holdInterruptedSalesforceActivity();
  expect((await delivery(eventId)).status).toBe('uncertain');
  await worker.runSalesforceBatch();
  expect(posts).toHaveLength(0);
});
test('another account sees neither consent nor delivery receipts', async () => {
  const owner = await account();
  await event(owner);
  await worker.runSalesforceBatch();
  const response = await h.request('/salesforce/settings', {
    user: h.identity(),
  });
  expect(await response.json()).toMatchObject({
    enabled: false,
    configured: false,
    counts: {},
    recent: [],
  });
});
test('opt-out during a slow provider preflight prevents the not-yet-submitted write', async () => {
  const owner = await account();
  const eventId = await event(owner);
  calls = [];
  mode = 'revokeDuringIdentity';
  await worker.runSalesforceBatch();
  expect(posts).toHaveLength(0);
  expect((await delivery(eventId)).status).toBe('suppressed');
});
test('explicit provider write rejection is blocked without automatic replay', async () => {
  const owner = await account();
  const eventId = await event(owner);
  mode = 'denied';
  await worker.runSalesforceBatch();
  expect((await delivery(eventId)).status).toBe('blocked');
  mode = 'contact';
  await worker.runSalesforceBatch();
  expect(posts).toHaveLength(1);
});
test('new consent suppresses old queue and never replays interrupted or historical activity', async () => {
  const owner = await account();
  const eventId = await event(owner);
  await store.enqueueSalesforceActivity();
  await settings.updateSalesforceSubscription(owner, false);
  await settings.updateSalesforceSubscription(owner, true);
  await worker.runSalesforceBatch();
  expect((await delivery(eventId)).status).toBe('suppressed');
  expect(posts).toHaveLength(0);
});
