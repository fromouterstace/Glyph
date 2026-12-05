import { beforeAll, afterAll, beforeEach, expect, test, vi } from 'vitest';
import { isolatedDatabase } from '../lib/database-fixture.mjs';
const mock = vi.hoisted(() => ({ proxy: vi.fn() }));
vi.mock('@replit/connectors-sdk', () => ({
  ReplitConnectors: class {
    proxy(...args) {
      return mock.proxy(...args);
    }
  },
}));
import { contactEmailedLeads } from '../../artifacts/api-server/src/lib/salesforce-lead-status';
const id = (n = 1) => `00Q${String(n).padStart(12, '0')}AAA`;
const identity = {
  organizationId: '00D000000000001AAA',
  userId: '005000000000001AAA',
};
const json = (value, status = 200) =>
  new Response(JSON.stringify(value), { status });
const rows = (records, extra = {}) => json({ records, done: true, ...extra });
let records, tasks, enhanced, patches, requests, mode, active, database;
beforeAll(async () => {
  database = await isolatedDatabase();
});
afterAll(async () => {
  await database?.close();
});
const snapshot = (n = 1) => ({
  salesforceId: id(n),
  stage: 'New',
  converted: false,
  modifiedAt: '2026-11-27T12:00:00.000+0000',
});
const raw = (n = 1) => ({
  Id: id(n),
  Status: 'New',
  IsConverted: false,
  LastModifiedDate: '2026-11-27T12:00:00.000+0000',
});
function describe(object) {
  const names = {
    Lead: ['Id', 'Status', 'IsConverted', 'LastModifiedDate'],
    Task: ['WhoId', 'IsClosed', 'IsDeleted', 'TaskSubtype', 'Subject', 'Type'],
    EmailMessageRelation: ['RelationId'],
    EmailMessage: ['Status', 'Incoming', 'IsDeleted'],
  }[object];
  return json({
    name: object,
    label: object,
    queryable: true,
    updateable: mode !== 'readonly',
    fields: names
      .filter((name) => !(mode === 'noType' && name === 'Type'))
      .map((name) => ({
        name,
        label: name,
        type: 'string',
        accessible: true,
        filterable: true,
        updateable: mode !== 'readonly',
        ...(name === 'Status'
          ? {
              picklistValues: [
                {
                  value:
                    mode === 'defaultStatus'
                      ? 'Working - Contacted'
                      : 'Contacted',
                  active: mode !== 'noStatus',
                },
                { value: 'Qualified', active: true },
              ],
            }
          : {}),
      })),
  });
}
function query(path) {
  const soql = new URL(`https://fixture.invalid${path}`).searchParams.get('q');
  if (soql.includes('FROM Task')) {
    expect(path).toContain('/queryAll?');
    expect(soql).toContain('IsClosed = true AND IsDeleted = false');
    expect(soql).toContain("TaskSubtype = 'Email'");
    expect(soql).toContain('Subject NOT IN');
    if (mode === 'historyPage')
      return rows([], {
        done: false,
        nextRecordsUrl: '/services/data/v66.0/query/01g000000000001AAA-2000',
      });
    if (mode === 'unsafeCursor')
      return rows([], {
        done: false,
        nextRecordsUrl: 'https://attacker.invalid/data',
      });
    return rows(tasks.map((WhoId) => ({ WhoId })));
  }
  expect(soql).toContain('FROM EmailMessageRelation');
  expect(soql).toContain("EmailMessage.Status = '3'");
  expect(soql).toContain(
    "EmailMessage.Incoming = true AND EmailMessage.Status != '5'",
  );
  expect(soql).toContain('EmailMessage.IsDeleted = false');
  return rows(enhanced.map((RelationId) => ({ RelationId })));
}
function patch(path, init) {
  const leadId = path.split('/').at(-1);
  const body = JSON.parse(init.body);
  patches.push({ id: leadId, body, headers: init.headers });
  expect(Object.keys(body)).toEqual(['Status']);
  expect(init.headers['If-Unmodified-Since']).toBe(
    'Fri, 27 Nov 2026 12:00:00 GMT',
  );
  if (mode === 'conflict') {
    records.get(leadId).Status = 'Qualified';
    return json([], 412);
  }
  if (mode === 'rate')
    return new Response('', { status: 429, headers: { 'retry-after': '120' } });
  if (mode === 'denied') return json([], 403);
  if (mode !== 'unconfirmed') records.get(leadId).Status = body.Status;
  if (mode === 'lost') throw new Error('Response lost');
  return new Response(null, { status: 204 });
}
beforeEach(async () => {
  await database.query('TRUNCATE glyph_salesforce_crm_sync');
  mode = '';
  tasks = [];
  enhanced = [];
  patches = [];
  requests = [];
  records = new Map([[id(), raw()]]);
  active = vi.fn(async () => {});
  mock.proxy.mockImplementation(async (_connector, path, init = {}) => {
    requests.push({ path, method: init.method });
    if (path === '/services/oauth2/userinfo')
      return json({
        organization_id:
          mode === 'switched' ? '00D000000000002AAA' : identity.organizationId,
        user_id: identity.userId,
      });
    if (path.endsWith('/describe')) return describe(path.split('/').at(-2));
    if (path.includes('/query?') || path.includes('/queryAll?'))
      return query(path);
    if (path.includes('/query/01g')) return rows([{ WhoId: id() }]);
    if (init.method === 'PATCH') return patch(path, init);
    const leadId = path.split('/').at(-1).split('?')[0];
    if (!records.has(leadId)) throw Error('Unexpected record');
    return json(records.get(leadId));
  });
});
test('existing completed logged email changes Salesforce and the confirmed Glyph snapshot; repeat scans do not write again', async () => {
  tasks = [id()];
  const lead = snapshot();
  expect(await contactEmailedLeads([lead], identity, active)).toBeNull();
  expect(lead.stage).toBe('Contacted');
  expect(patches).toHaveLength(1);
  expect(await contactEmailedLeads([lead], identity, active)).toBeNull();
  expect(patches).toHaveLength(1);
  expect(
    requests.every((request) => ['GET', 'PATCH'].includes(request.method)),
  ).toBe(true);
});
test('enhanced sent or received email activity also qualifies, but drafts and deleted emails are excluded', async () => {
  enhanced = [id()];
  const lead = snapshot();
  expect(await contactEmailedLeads([lead], identity, active)).toBeNull();
  expect(lead.stage).toBe('Contacted');
});
test('no qualifying email keeps New and never writes', async () => {
  const lead = snapshot();
  expect(await contactEmailedLeads([lead], identity, active)).toBeNull();
  expect(lead.stage).toBe('New');
  expect(patches).toHaveLength(0);
});
test('orgs without Task.Type still use their readable email subtype', async () => {
  mode = 'noType';
  tasks = [id()];
  const lead = snapshot();
  expect(await contactEmailedLeads([lead], identity, active)).toBeNull();
  const history = requests.find((request) =>
    request.path.includes('/queryAll?'),
  );
  expect(decodeURIComponent(history.path)).not.toContain(" OR Type = 'Email'");
  expect(lead.stage).toBe('Contacted');
});
test('converted and later-stage Leads remain untouched without even reading email content', async () => {
  const leads = [
    'Qualified',
    'Unqualified',
    'Nurturing',
    'Contacted',
    'Working',
    'Custom later stage',
  ].map((stage) => ({ ...snapshot(), stage }));
  leads.push({ ...snapshot(), converted: true });
  expect(await contactEmailedLeads(leads, identity, active)).toBeNull();
  expect(requests).toHaveLength(0);
});
test('missing writable permission or active Contacted status reports a warning without changing data', async () => {
  for (const value of ['readonly', 'noStatus']) {
    mode = value;
    expect(await contactEmailedLeads([snapshot()], identity, active)).toBe(
      'lead_status_permission_required',
    );
  }
  expect(patches).toHaveLength(0);
});
test('uses the actual active Salesforce Working - Contacted API value when needed', async () => {
  mode = 'defaultStatus';
  tasks = [id()];
  const lead = snapshot();
  expect(await contactEmailedLeads([lead], identity, active)).toBeNull();
  expect(lead.stage).toBe('Working - Contacted');
});
test('rereads before writing and preserves a newly qualified or converted Lead', async () => {
  tasks = [id()];
  records.get(id()).Status = 'Qualified';
  const lead = snapshot();
  expect(await contactEmailedLeads([lead], identity, active)).toBeNull();
  expect(patches).toHaveLength(0);
  expect(lead.stage).toBe('Qualified');
});
test('conditional-update conflicts do not overwrite a concurrent status change', async () => {
  mode = 'conflict';
  tasks = [id()];
  const lead = snapshot();
  expect(await contactEmailedLeads([lead], identity, active)).toBeNull();
  expect(lead.stage).toBe('Qualified');
});
test('an unconfirmed write is not presented as Contacted', async () => {
  mode = 'unconfirmed';
  tasks = [id()];
  const lead = snapshot();
  expect(await contactEmailedLeads([lead], identity, active)).toBe(
    'lead_status_update_failed',
  );
  expect(lead.stage).toBe('New');
});
test('a lost response is retried by rereading Salesforce, not by blindly repeating PATCH', async () => {
  mode = 'lost';
  tasks = [id()];
  const lead = snapshot();
  expect(await contactEmailedLeads([lead], identity, active)).toBe(
    'lead_status_update_failed',
  );
  mode = '';
  expect(await contactEmailedLeads([lead], identity, active)).toBeNull();
  expect(lead.stage).toBe('Contacted');
  expect(patches).toHaveLength(1);
});
test('honors provider quota cooldown', async () => {
  tasks = [id()];
  mode = 'rate';
  await expect(
    contactEmailedLeads([snapshot()], identity, active),
  ).rejects.toMatchObject({ code: 'rate_limited', retryAfter: 120 });
});
test('rejects changed identities before any write', async () => {
  tasks = [id()];
  mode = 'switched';
  await expect(
    contactEmailedLeads([snapshot()], identity, active),
  ).rejects.toMatchObject({ code: 'connection_changed' });
  expect(patches).toHaveLength(0);
});
test('email history pagination is followed and unsafe cursors never cause a write', async () => {
  mode = 'historyPage';
  expect(await contactEmailedLeads([snapshot()], identity, active)).toBeNull();
  expect(patches).toHaveLength(1);
  patches = [];
  mode = 'unsafeCursor';
  expect(await contactEmailedLeads([snapshot()], identity, active)).toBe(
    'lead_status_update_failed',
  );
  expect(patches).toHaveLength(0);
  expect(requests.every((request) => !request.path.startsWith('http'))).toBe(
    true,
  );
});
test('expired leases or stopped workers cannot write', async () => {
  const { SalesforceError } =
    await import('../../artifacts/api-server/src/lib/salesforce-provider');
  tasks = [id()];
  active.mockImplementation(async () => {
    throw new SalesforceError('interrupted');
  });
  await expect(
    contactEmailedLeads([snapshot()], identity, active),
  ).rejects.toMatchObject({ code: 'interrupted' });
  expect(patches).toHaveLength(0);
});
