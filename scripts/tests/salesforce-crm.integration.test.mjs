import { beforeAll, beforeEach, afterAll, test, expect, vi } from 'vitest';
import {
  serviceHarness,
  edge,
  json,
  defaultProvider,
} from './helpers/service-harness.mjs';
import { fixtureId } from '../lib/database-fixture.mjs';

const admins = process.env.GLYPH_ADMIN_EMAILS;
const id = (prefix, n = 1) => prefix + String(n).padStart(12, '0') + 'AAA';
const cursor = '/services/data/v66.0/query/' + id('01g') + '-2';
const opportunityCursor = '/services/data/v66.0/query/' + id('01g', 2) + '-2';
let h, run, queue, mode, source, identityReads, firstSize;
const lead = (n) => ({
  Id: id('00Q', n),
  Name: `Lead ${String(n).padStart(4, '0')}`,
  Email: n === 1 ? null : `sf-${n}@example.invalid`,
  Company: 'Same Company',
  Title: `Title ${n}`,
  Phone: `555-010${n % 10}`,
  Website: null,
  Company_LinkedIn_URL__c: null,
  Company_LinkedIn_Secondary_URL__c: null,
  Status: n === 2 ? 'Converted' : 'Working',
  IsConverted: n === 2,
  HasOptedOutOfEmail: n === 3,
  LastModifiedDate: '2026-11-27T12:00:00.000+0000',
});
const opportunity = (n) => ({
  Id: id('006', n),
  Name: `Opportunity ${n}`,
  StageName: n === 3 ? 'Closed Won' : 'Discovery',
  Amount: n === 1 ? 0 : 12000,
  CloseDate: '2026-12-31',
  AccountId: n === 3 ? null : id('001'),
  Account: n === 3 ? null : { Name: 'Same Company' },
  LastModifiedDate: '2026-11-27T12:00:00.000+0000',
});
function provider(integration, path, options) {
  if (integration !== 'salesforce')
    return defaultProvider(integration, path, options);
  if (options.method === 'PATCH') {
    return contactedLeadPatch(options);
  }
  expect(options.method).toBe('GET');
  if (path.startsWith('/services/data/v66.0/queryAll?'))
    return json({
      records: mode === 'skipContacted' ? [] : [{ WhoId: source.Lead[0].Id }],
      done: true,
    });
  if (path.includes('/sobjects/Lead/') && !path.endsWith('/describe'))
    return json(source.Lead[0]);
  if (path === '/services/oauth2/userinfo') {
    return crmIdentity();
  }
  if (path.endsWith('/describe')) {
    return describe(path.split('/').at(-2));
  }
  if (
    path === cursor ||
    path === opportunityCursor ||
    path.startsWith('/services/data/v66.0/query?q=')
  ) {
    return queryPage(path);
  }
  throw new Error(`Unexpected Salesforce path ${path}`);
}

function crmIdentity() {
  identityReads++;
  return json({
    organization_id: id(
      '00D',
      mode === 'flip' && identityReads % 2 === 0 ? 2 : 1,
    ),
    user_id: id('005'),
  });
}

function contactedLeadPatch(options) {
  expect(mode.startsWith('contacted')).toBe(true);
  expect(JSON.parse(options.body)).toEqual({ Status: 'Contacted' });
  if (mode === 'contactedDenied') return json([], 403);
  source.Lead[0].Status = 'Contacted';
  return new Response(null, { status: 204 });
}

function queryPage(path) {
  const next = path === cursor || path === opportunityCursor;
  const object = next
    ? path === cursor
      ? 'Lead'
      : 'Opportunity'
    : /FROM (Lead|Opportunity)/.exec(decodeURIComponent(path))[1];
  if (object === 'Lead' && mode === 'quota')
    return json({}, 429, { 'retry-after': '600' });
  if (object === 'Lead' && next && mode === 'broken') return json({}, 503);
  if (object === 'Lead' && next && mode === 'expired') return json({}, 400);
  return sourceRows(object, next);
}
function sourceRows(object, next) {
  const all = source[object];
  const paginate = object === 'Lead' || mode === 'both';
  const rows = !paginate
    ? all
    : next
      ? all.slice(firstSize)
      : all.slice(0, firstSize);
  const done =
    !paginate || (next && mode !== 'repeat') || all.length <= firstSize;
  return json({
    records: rows,
    totalSize: all.length,
    done,
    ...(!done
      ? {
          nextRecordsUrl:
            mode === 'unsafe'
              ? 'http://attacker.invalid/steal'
              : object === 'Lead'
                ? cursor
                : opportunityCursor,
        }
      : {}),
  });
}
function describe(object) {
  if (object === 'Task')
    return json({
      name: object,
      label: object,
      queryable: true,
      fields: ['WhoId', 'IsClosed', 'IsDeleted', 'TaskSubtype', 'Subject'].map(
        (name) => ({ name, label: name, type: 'string' }),
      ),
    });
  const fields =
    object === 'Account'
      ? ['Id', 'Name']
      : Object.keys(object === 'Lead' ? lead(1) : opportunity(1)).filter(
          (name) => name !== 'Account',
        );
  return json({
    name: object,
    label: object,
    queryable: true,
    updateable: true,
    fields: fields.map((name) => ({
      name,
      label: name,
      type: 'string',
      accessible: !(mode === 'restricted' && name === 'Email'),
      updateable: true,
      ...(name === 'Status'
        ? { picklistValues: [{ value: 'Contacted', active: true }] }
        : {}),
    })),
  });
}
beforeAll(async () => {
  process.env.GLYPH_ADMIN_EMAILS = 'admin@example.invalid';
  process.env.GLYPH_SALESFORCE_CRM_SYNC = 'enabled';
  h = await serviceHarness();
  ({ runSalesforceCrmBatch: run } =
    await import('../../artifacts/api-server/src/lib/salesforce-crm-worker.ts'));
  ({ queueCrmSync: queue } =
    await import('../../artifacts/api-server/src/lib/salesforce-crm-store.ts'));
});
afterAll(async () => {
  if (admins === undefined) delete process.env.GLYPH_ADMIN_EMAILS;
  else process.env.GLYPH_ADMIN_EMAILS = admins;
  await h?.close();
});
beforeEach(async () => {
  edge.now = new Date().getTime();
  mode = 'normal';
  identityReads = 0;
  firstSize = 2;
  source = {
    Lead: Array.from({ length: 54 }, (_, i) => lead(i + 1)),
    Opportunity: [1, 2, 3].map(opportunity),
  };
  edge.proxy.mockClear();
  edge.proxy.mockImplementation(provider);
  await h.sql(
    'TRUNCATE glyph_salesforce_crm_records, glyph_salesforce_crm_sync',
  );
});
async function list(section = 'leads', suffix = '', user = 'reader') {
  const result = await h.request(
    `/crm/salesforce?section=${section}${suffix}`,
    { user },
  );
  expect(result.status).toBe(200);
  return result.json();
}
async function complete() {
  await run();
  await run();
}
async function rescan() {
  await queue();
  await complete();
}

test('automatic pages resume and mirror every Lead and distinct Opportunity with no Gmail or Salesforce writes', async () => {
  await run();
  expect(await list()).toMatchObject({
    total: 2,
    sync: { phase: 'syncing', processed: 2, expected: 54, lastSuccessAt: null },
  });
  await run();
  const leads = await list();
  expect(leads).toMatchObject({
    total: 54,
    limit: 50,
    sync: { phase: 'ready', processed: 54, expected: 54 },
  });
  expect(leads.items).toHaveLength(50);
  expect(leads.items[0]).toMatchObject({ email: null, converted: false });
  expect(leads.items[1].converted).toBe(true);
  expect(leads.items[2].optedOut).toBe(true);
  expect((await list('leads', '&offset=50')).items).toHaveLength(4);
  expect((await list('leads', '&search=0054')).items[0].id).toBe(id('00Q', 54));
  expect((await list('leads', '&search=%25')).total).toBe(0);
  const opportunities = await list(
    'opportunities',
    '',
    'another-signed-in-user',
  );
  expect(opportunities.total).toBe(3);
  expect(opportunities.items[0]).toMatchObject({
    company: 'Same Company',
    amount: '0',
    currency: null,
    closeDate: '2026-12-31',
  });
  expect(opportunities.items[1].company).toBe('Same Company');
  expect(opportunities.items[2]).toMatchObject({
    company: null,
    email: null,
    stage: 'Closed Won',
  });
  expect((await list('opportunities', '&stage=Closed%20Won')).total).toBe(1);
  expect(
    edge.proxy.mock.calls.every(
      ([integration, , options]) =>
        integration === 'salesforce' && options.method === 'GET',
    ),
  ).toBe(true);
});
test('Salesforce company matching prefers email suffix and keeps a populated alternate social field', async () => {
  mode = 'skipContacted';
  source.Lead = [
    {
      ...lead(1),
      Email: 'person@email-company.com',
      Company: 'Email Company',
      Website: 'https://different-website.com/',
      Company_LinkedIn_URL__c: null,
      Company_LinkedIn_Secondary_URL__c:
        'https://www.linkedin.com/company/email-company',
    },
  ];
  source.Opportunity = [];
  await run();
  const response = await h.request('/companies/email-company.com', {
    user: 'reader',
  });
  expect(response.status).toBe(200);
  const detail = await response.json();
  expect(detail.company).toMatchObject({
    domain: 'email-company.com',
    name: 'Email Company',
    website: 'https://different-website.com/',
    socialLinks: [
      {
        platform: 'linkedin',
        url: 'https://www.linkedin.com/company/email-company',
      },
    ],
  });
  expect(detail.salesforceContacts).toHaveLength(1);
});

test('Salesforce company fields create read-only shared company profiles and Lead points of contact', async () => {
  mode = 'skipContacted';
  source.Lead = [
    {
      ...lead(1),
      Name: 'Avery Owner',
      Email: 'avery@acme-example.com',
      Company: 'Acme Example',
      Title: 'Founder',
      Phone: '+1 555 0100',
      Website: 'https://www.acme-example.com/about',
      Company_LinkedIn_URL__c: 'https://www.linkedin.com/company/acme-example',
    },
    {
      ...lead(2),
      Name: 'Morgan Owner',
      Email: 'morgan@gmail.com',
      Company: 'Private Domainless Company',
      Title: 'Operations',
      Website: null,
      Company_LinkedIn_URL__c:
        'https://www.linkedin.com/company/private-domainless-company',
    },
  ];
  source.Opportunity = [];
  await run();

  const synced = await h.sql(
    `SELECT salesforce_id,company_key,company_domain,company_name,website,
      social_links,title,phone FROM glyph_salesforce_crm_records
     WHERE object_type='Lead' ORDER BY salesforce_id`,
  );
  expect(synced.rows).toMatchObject([
    {
      company_key: 'acme-example.com',
      company_domain: 'acme-example.com',
      company_name: 'Acme Example',
      website: 'https://www.acme-example.com/about',
      social_links: [
        {
          platform: 'linkedin',
          url: 'https://www.linkedin.com/company/acme-example',
        },
      ],
      title: 'Founder',
      phone: '+1 555 0100',
    },
    {
      company_key: expect.stringMatching(/^sf-[a-f0-9]{32}$/),
      company_domain: null,
      company_name: 'Private Domainless Company',
      website: '',
      title: 'Operations',
    },
  ]);

  const directory = await (
    await h.request('/companies?search=Acme%20Example', { user: 'reader' })
  ).json();
  expect(directory.companies).toHaveLength(1);
  const company = directory.companies[0];
  expect(company).toMatchObject({
    id: 'acme-example.com',
    domain: 'acme-example.com',
    name: 'Acme Example',
    website: 'https://www.acme-example.com/about',
    socialLinks: [
      {
        platform: 'linkedin',
        url: 'https://www.linkedin.com/company/acme-example',
      },
    ],
    contactCount: 1,
    canEdit: false,
  });
  const detail = await (
    await h.request(`/companies/${company.id}`, { user: 'another-reader' })
  ).json();
  expect(detail.salesforceContacts).toMatchObject([
    {
      id: source.Lead[0].Id,
      name: 'Avery Owner',
      email: 'avery@acme-example.com',
      title: 'Founder',
      phone: '+1 555 0100',
      stage: 'Working',
      optedOut: false,
    },
  ]);
  expect(detail.contacts).toEqual([]);

  const domainless = await (
    await h.request('/companies?search=Private%20Domainless%20Company', {
      user: 'reader',
    })
  ).json();
  expect(domainless.companies).toHaveLength(1);
  expect(domainless.companies[0]).toMatchObject({
    id: expect.stringMatching(/^sf-[a-f0-9]{32}$/),
    domain: null,
    website: '',
    websiteSuggested: false,
    contactCount: 1,
  });
  const domainlessDetail = await (
    await h.request(`/companies/${domainless.companies[0].id}`, {
      user: 'reader',
    })
  ).json();
  expect(domainlessDetail.salesforceContacts[0]).toMatchObject({
    name: 'Morgan Owner',
    email: 'morgan@gmail.com',
  });
  expect(
    Number(
      (
        await h.sql(
          `SELECT count(*) FROM glyph_contacts WHERE email IN ('avery@acme-example.com','morgan@gmail.com')`,
        )
      ).rows[0].count,
    ),
  ).toBe(0);
});
test('resync updates by source ID without overwriting Glyph contacts, stages, notes or sequences', async () => {
  const contactId = fixtureId();
  await h.sql(
    `INSERT INTO glyph_contacts(id,owner_id,first_name,last_name,email,email_suffix) VALUES($1,'owner','Keep','Name','sf-2@example.invalid','example.invalid')`,
    [contactId],
  );
  await h.sql(
    `INSERT INTO glyph_crm_records(owner_id,contact_email,stage,notes) VALUES('owner','sf-2@example.invalid','Sales Opportunity','Keep these notes')`,
  );
  const before = (
    await h.sql('SELECT * FROM glyph_contacts WHERE id=$1', [contactId])
  ).rows;
  await complete();
  source.Lead[1].Name = 'Updated in Salesforce';
  await rescan();
  expect((await list('leads', '&search=Updated')).items).toHaveLength(1);
  expect(
    (await h.sql('SELECT * FROM glyph_contacts WHERE id=$1', [contactId])).rows,
  ).toEqual(before);
  expect(
    (
      await h.sql(
        `SELECT stage,notes FROM glyph_crm_records WHERE owner_id='owner'`,
      )
    ).rows[0],
  ).toEqual({ stage: 'Sales Opportunity', notes: 'Keep these notes' });
  expect(
    Number(
      (await h.sql('SELECT count(*) FROM glyph_salesforce_crm_records')).rows[0]
        .count,
    ),
  ).toBe(57);
  const native = await (
    await h.request('/crm?section=opportunities', { user: 'different-viewer' })
  ).json();
  expect(native.items.some((r) => r.contactId === contactId)).toBe(false);
  expect(
    (
      await h.request(`/crm/${contactId}`, {
        user: 'different-viewer',
        method: 'PATCH',
        body: { stage: null, closedOutcome: null, notes: 'wrong' },
      })
    ).status,
  ).toBe(404);
});
test('failed partial scans preserve prior rows; only complete scans retire missing source records without deleting them', async () => {
  await complete();
  source.Lead.pop();
  await queue();
  mode = 'broken';
  await complete();
  expect(await list()).toMatchObject({
    total: 54,
    sync: { phase: 'error', processed: 2 },
  });
  mode = 'normal';
  await queue();
  await run();
  expect(await list()).toMatchObject({ total: 53, sync: { phase: 'ready' } });
  expect(
    Number(
      (await h.sql('SELECT count(*) FROM glyph_salesforce_crm_records')).rows[0]
        .count,
    ),
  ).toBe(57);
});
test('both source objects independently resume beyond the first Salesforce page', async () => {
  mode = 'both';
  source.Opportunity = Array.from({ length: 55 }, (_, n) => opportunity(n + 1));
  await run();
  expect((await list('opportunities')).sync.phase).toBe('syncing');
  await run();
  expect((await list('opportunities')).total).toBe(55);
  expect(
    (await list('opportunities', '&search=Opportunity%2055')).items[0].id,
  ).toBe(id('006', 55));
});
test('expired saved cursors restart safely without duplicate records or false completion', async () => {
  await run();
  mode = 'expired';
  await run();
  expect((await list()).sync.phase).toBe('error');
  expect(
    (
      await h.sql(
        `SELECT cursor FROM glyph_salesforce_crm_sync WHERE object_type='Lead'`,
      )
    ).rows[0].cursor,
  ).toBeNull();
  mode = 'normal';
  await rescan();
  expect(await list()).toMatchObject({ total: 54, sync: { phase: 'ready' } });
});
test('repeated cursors are held without committing the repeated page', async () => {
  mode = 'repeat';
  await complete();
  expect(await list()).toMatchObject({
    total: 2,
    sync: { phase: 'error', processed: 2 },
  });
});
test('source quotas cool down both objects and manual refresh cannot bypass the provider delay', async () => {
  mode = 'quota';
  await run();
  expect((await list()).sync).toMatchObject({ phase: 'error', processed: 0 });
  expect((await list('opportunities')).sync.phase).toBe('error');
  expect(await queue()).toEqual({ requested: false });
  const calls = edge.proxy.mock.calls.length;
  await run();
  expect(edge.proxy.mock.calls).toHaveLength(calls);
});
test('field permissions omit unreadable fields even if extra data appears in a provider response', async () => {
  mode = 'restricted';
  await complete();
  const result = await list();
  expect(result.sync.omittedFields).toContain('Email');
  expect(result.items.every((record) => record.email === null)).toBe(true);
});
test.each(['unsafe', 'flip'])(
  'unsafe cursor/identity changes never commit an unverified page: %s',
  async (value) => {
    mode = value;
    await run();
    expect((await list()).total).toBe(0);
    expect((await list()).sync.phase).toBe('error');
    expect(
      edge.proxy.mock.calls.every(([, path]) => path.startsWith('/services/')),
    ).toBe(true);
  },
);
test('source duplicates across pages cannot make an incomplete mirror look complete', async () => {
  source.Lead[53] = { ...source.Lead[0] };
  await complete();
  expect(await list()).toMatchObject({
    total: 2,
    sync: { phase: 'error', processed: 2 },
  });
});
test('signed-in viewing is shared, anonymous access and foreign writes are denied, manual refresh is admin-only', async () => {
  for (const path of [
    '/crm/salesforce?section=leads',
    '/crm/salesforce?section=opportunities',
  ])
    expect((await h.request(path)).status).toBe(401);
  expect(
    (await h.request('/crm/salesforce/sync', { method: 'POST' })).status,
  ).toBe(401);
  expect(
    (
      await h.request('/crm/salesforce/sync', {
        user: 'reader',
        method: 'POST',
        body: { isAdmin: true },
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await h.request('/crm/salesforce/sync', {
        user: 'system_admin',
        method: 'POST',
        headers: { origin: 'https://attacker.invalid' },
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await h.request('/crm/salesforce/sync', {
        user: 'system_admin',
        method: 'POST',
      })
    ).status,
  ).toBe(202);
  for (const query of [
    'section=unknown',
    'section=leads&offset=-1',
    'section=leads&ownerId=spoof',
  ])
    expect(
      (await h.request(`/crm/salesforce?${query}`, { user: 'reader' })).status,
    ).toBe(400);
});
test('database keys and checks reject duplicate source IDs, unknown objects and invalid progress', async () => {
  const insert = `INSERT INTO glyph_salesforce_crm_records(organization_id,object_type,salesforce_id,name,run_id) VALUES($1,$2,$3,'Fixture','run')`;
  await expect(
    h.sql(insert, [id('00D'), 'User', id('00Q')]),
  ).rejects.toMatchObject({ code: '23514' });
  await h.sql(insert, [id('00D'), 'Lead', id('00Q')]);
  await expect(
    h.sql(insert, [id('00D'), 'Lead', id('00Q')]),
  ).rejects.toMatchObject({ code: '23505' });
  await h.sql(insert, [id('00D', 2), 'Lead', id('00Q')]);
  await expect(
    h.sql(
      `INSERT INTO glyph_salesforce_crm_sync(object_type,processed) VALUES('Lead',-1)`,
    ),
  ).rejects.toMatchObject({ code: '23514' });
  await expect(
    h.sql(
      `INSERT INTO glyph_salesforce_crm_sync(object_type,expected) VALUES('Lead',-1)`,
    ),
  ).rejects.toMatchObject({ code: '23514' });
  await expect(
    h.sql(`INSERT INTO glyph_salesforce_crm_sync(object_type) VALUES('User')`),
  ).rejects.toMatchObject({ code: '23514' });
});
test('expired worker leases fence stale writes before any record or checkpoint is changed', async () => {
  const {
    claimCrmSync,
    beginCrmScan,
    commitCrmPage,
    failCrmSync,
    renewCrmLease,
  } =
    await import('../../artifacts/api-server/src/lib/salesforce-crm-store.ts');
  let old = await claimCrmSync('Lead');
  expect(await claimCrmSync('Lead')).toBeNull();
  old = await beginCrmScan(
    old,
    { organizationId: id('00D'), userId: id('005') },
    { fields: ['Id', 'Name'], omitted: [] },
  );
  await h.sql(
    `UPDATE glyph_salesforce_crm_sync SET lease_until=now()-interval '1 second' WHERE object_type='Lead'`,
  );
  const next = await claimCrmSync('Lead');
  expect(next.leaseToken).not.toBe(old.leaseToken);
  expect(await renewCrmLease(old)).toBe(false);
  expect(await renewCrmLease(next)).toBe(true);
  const page = {
    records: [{ salesforceId: id('00Q'), name: 'Stale worker' }],
    expected: 1,
    nextCursor: null,
    done: true,
  };
  expect(await commitCrmPage(old, page)).toBe(false);
  expect((await list()).total).toBe(0);
  const statuses = () =>
    h.sql(`SELECT * FROM glyph_salesforce_crm_sync ORDER BY object_type`);
  const before = await statuses();
  await failCrmSync(old, 'rate_limited', 86_400_000);
  expect(await statuses()).toEqual(before);
});
test('confirmed Contacted updates flow through the real worker, mirror and shared API', async () => {
  mode = 'contacted';
  source.Lead = [{ ...lead(1), Status: 'New' }];
  await run();
  const page = await list();
  expect(source.Lead[0].Status).toBe('Contacted');
  expect(page.items[0].stage).toBe('Contacted');
  expect(page.sync.phase).toBe('ready');
  expect(page.sync.error).toBeNull();
});
test('a rejected status write keeps imported records readable and surfaces the failure', async () => {
  mode = 'contactedDenied';
  source.Lead = [{ ...lead(1), Status: 'New' }];
  await run();
  const page = await list();
  expect(source.Lead[0].Status).toBe('New');
  expect(page.total).toBe(1);
  expect(page.items[0].stage).toBe('New');
  expect(page.sync.phase).toBe('error');
  expect(page.sync.error).toMatch(/Contacted update/);
});
test('a connector identity change fences other object leases and hides previous-principal cache while rescanning', async () => {
  await complete();
  const { claimCrmSync, beginCrmScan, commitCrmPage } =
    await import('../../artifacts/api-server/src/lib/salesforce-crm-store.ts');
  await queue();
  const stale = await claimCrmSync('Opportunity');
  const next = await claimCrmSync('Lead');
  await beginCrmScan(
    next,
    { organizationId: id('00D', 2), userId: id('005', 2) },
    { fields: ['Id', 'Name'], omitted: [] },
  );
  expect((await list('opportunities')).total).toBe(0);
  expect(
    await commitCrmPage(stale, {
      records: [],
      expected: 0,
      done: true,
      nextCursor: null,
    }),
  ).toBe(false);
  expect(
    Number(
      (await h.sql('SELECT count(*) FROM glyph_salesforce_crm_records')).rows[0]
        .count,
    ),
  ).toBe(57);
});

test('a paused mirror says so, keeps records and refuses a manual refresh', async () => {
  await complete();
  vi.stubEnv('GLYPH_SALESFORCE_CRM_SYNC', '');
  try {
    const page = await list();
    expect(page.sync).toMatchObject({ phase: 'paused', nextSyncAt: null });
    expect(page.total).toBeGreaterThan(0);
    const result = await h.request('/crm/salesforce/sync', {
      user: 'admin',
      method: 'POST',
    });
    expect(result.status).toBe(403);
  } finally {
    vi.unstubAllEnvs();
  }
});
