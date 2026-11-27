import { beforeAll, beforeEach, afterAll, test, expect } from 'vitest';
import {
  serviceHarness,
  edge,
  json,
  defaultProvider,
  gmailConnections,
  mailbox,
} from './helpers/service-harness.mjs';
const originalAdmins = process.env.GLYPH_ADMIN_EMAILS;
const id = (prefix, n = 1) => prefix + String(n).padStart(12, '0') + 'AAA';
let h, mode, identityReads, queries;
const names = [
  'Id',
  'Name',
  'FirstName',
  'LastName',
  'Email',
  'Company',
  'IsConverted',
  'HasOptedOutOfEmail',
  'Title',
  'Notes__c',
  'Amount__c',
  'Flag__c',
  'Address__c',
  'Missing__c',
];
const metadata = () => [
  ...names.map((name) => ({
    name,
    label: name,
    type: name === 'Email' ? 'email' : 'string',
    custom: name.endsWith('__c'),
    filterable: true,
    nameField: name === 'Name',
  })),
  ...Array.from({ length: 101 }, (_, i) => ({
    name: `Extra_${i}__c`,
    label: `Extra ${i}`,
    type: 'string',
    custom: true,
  })),
  {
    name: 'Forbidden__c',
    label: 'Forbidden',
    type: 'string',
    accessible: false,
  },
];
const lead = (n = 1) => ({
  Id: id('00Q', n),
  Name: `Person ${n}`,
  FirstName: `First ${n}`,
  LastName: `Last ${n}`,
  Email: `sf-fields-${n}@example.invalid`,
  Company: `Company ${n}`,
  IsConverted: false,
  HasOptedOutOfEmail: false,
  Title: `Engineer ${n}`,
  Notes__c: 'Line one\nLine two',
  Amount__c: 0,
  Flag__c: false,
  Address__c: { city: 'Example', country: 'US' },
  Missing__c: null,
  Extra_100__c: 'Beyond the first hundred',
});
function provider(integration, path, options) {
  if (integration !== 'salesforce')
    return defaultProvider(integration, path, options);
  if (options.method !== 'GET')
    throw new Error('Salesforce writes are forbidden in field tests');
  if (path === '/services/oauth2/userinfo') {
    identityReads++;
    return json({
      organization_id:
        mode === 'changed' && identityReads > 1 ? id('00D', 2) : id('00D'),
      user_id: id('005'),
    });
  }
  if (path === '/services/data/v66.0/sobjects')
    return json({
      sobjects: [
        { name: 'Lead', label: 'Lead', queryable: true },
        { name: 'Account', label: 'Account', queryable: true },
        { name: 'Hidden', label: 'Hidden', queryable: false },
      ],
    });
  if (path.endsWith('/describe')) {
    const name = path.split('/').at(-2);
    return json({
      name,
      label: name,
      queryable: name !== 'Hidden',
      fields: metadata(),
    });
  }
  if (path.includes('/query?')) {
    const q = new URL(path, 'https://fixture.invalid').searchParams.get('q');
    queries.push(q);
    if (mode === 'denied') return json({}, 403);
    const isAccount = q.includes(' FROM Account ');
    let records = isAccount
      ? [{ ...lead(), Id: id('001'), Name: 'Chosen account' }]
      : [lead(), lead(2)];
    if (mode === 'blank-first') records[0].FirstName = null;
    if (mode === 'null-name') records[0].Name = 'null';
    if (mode === 'null-email')
      Object.assign(records[0], { Name: null, Email: null });
    if (q.includes('Id IN'))
      records = records.filter((record) => q.includes(`'${record.Id}'`));
    const exact = q.match(/Id = '([^']+)'/)?.[1];
    if (exact) records = records.filter((record) => record.Id === exact);
    const after = q.match(/Id > '([^']+)'/)?.[1];
    if (after) records = records.filter((record) => record.Id > after);
    const fields = q
      .match(/^SELECT (.+?) FROM/)[1]
      .split(',')
      .map((name) => name.trim());
    return json({
      done: true,
      records: records.map((record) =>
        Object.fromEntries(
          fields
            .filter((name) => mode !== 'omitted' || name !== 'Title')
            .map((name) => [name, record[name] ?? null]),
        ),
      ),
    });
  }
  throw new Error('Unexpected Salesforce fixture read');
}
const request = (path, options = {}) =>
  h.request(path, { user: 'system_admin', ...options });
const selection = (extra = {}) => ({
  organizationId: id('00D'),
  objectName: 'Lead',
  recordId: id('00Q'),
  fieldNames: ['Title'],
  ...extra,
});
beforeAll(async () => {
  process.env.GLYPH_ADMIN_EMAILS = mailbox;
  h = await serviceHarness();
});
beforeEach(async () => {
  await h.sql(
    'TRUNCATE glyph_sequence_attempts,glyph_sequence_enrollments,glyph_sequences,glyph_contacts CASCADE',
  );
  edge.now = new Date().getTime();
  mode = 'ok';
  identityReads = 0;
  queries = [];
  edge.proxy.mockReset().mockImplementation(provider);
  edge.connections.mockResolvedValue(gmailConnections());
  edge.getUser.mockImplementation(async (user) => ({
    emailAddresses: [
      {
        emailAddress:
          user === 'system_admin' ? mailbox : 'ordinary@example.invalid',
        verification: { status: 'verified' },
      },
    ],
  }));
});
afterAll(async () => {
  if (originalAdmins === undefined) delete process.env.GLYPH_ADMIN_EMAILS;
  else process.env.GLYPH_ADMIN_EMAILS = originalAdmins;
  await h?.close();
});
test('discovers every standard/custom field without a fifty-field whitelist', async () => {
  const objects = await (await request('/salesforce/objects')).json();
  expect(objects.objects.map((object) => object.name)).toEqual([
    'Lead',
    'Account',
  ]);
  const response = await request('/salesforce/fields?objectName=Lead');
  expect(response.status).toBe(200);
  const catalog = await response.json();
  expect(catalog.fields.length).toBeGreaterThan(100);
  expect(
    catalog.fields.find((field) => field.name === 'Extra_100__c').token,
  ).toBe('{{Lead.Extra_100__c}}');
  expect(catalog.fields.some((field) => field.name === 'Forbidden__c')).toBe(
    false,
  );
});
test('record browsing and selection support a chosen non-Lead record', async () => {
  const page = await (
    await request('/salesforce/records?objectName=Account')
  ).json();
  expect(page.records[0]).toEqual({
    id: id('001'),
    label: 'Chosen account · sf-fields-1@example.invalid',
  });
  const response = await request('/salesforce/record-fields', {
    method: 'POST',
    body: selection({
      objectName: 'Account',
      recordId: id('001'),
      fieldNames: ['Name'],
    }),
  });
  expect(response.status).toBe(200);
  expect((await response.json()).values).toEqual([
    { name: 'Name', value: 'Chosen account' },
  ]);
  mode = 'null-name';
  const emailPage = await (
    await request('/salesforce/records?objectName=Lead')
  ).json();
  expect(emailPage.records[0].label).toBe('sf-fields-1@example.invalid');
  mode = 'null-email';
  const idPage = await (
    await request('/salesforce/records?objectName=Lead')
  ).json();
  expect(idPage.records[0].label).toBe(id('00Q'));
});
test('field reads preserve false, zero, compound values, newlines and missing data', async () => {
  const response = await request('/salesforce/record-fields', {
    method: 'POST',
    body: selection({
      fieldNames: [
        'Amount__c',
        'Flag__c',
        'Address__c',
        'Notes__c',
        'Missing__c',
        'Extra_100__c',
      ],
    }),
  });
  expect(response.status).toBe(200);
  const values = Object.fromEntries(
    (await response.json()).values.map((field) => [field.name, field.value]),
  );
  expect(values).toMatchObject({
    Amount__c: '0',
    Flag__c: 'false',
    Address__c: '{"city":"Example","country":"US"}',
    Notes__c: 'Line one\nLine two',
    Missing__c: null,
    Extra_100__c: 'Beyond the first hundred',
  });
});
test('all metadata and value endpoints require real authentication and administrator access', async () => {
  for (const path of [
    '/salesforce/objects',
    '/salesforce/fields?objectName=Lead',
    '/salesforce/records?objectName=Lead',
    '/salesforce/record-fields',
  ]) {
    const options = path.endsWith('record-fields')
      ? { method: 'POST', body: selection() }
      : {};
    expect((await request(path, { ...options, user: null })).status).toBe(401);
    expect(
      (await request(path, { ...options, user: h.identity() })).status,
    ).toBe(403);
  }
});
test('Salesforce field authorization never intercepts unrelated Glyph routes', async () => {
  expect((await request('/messages', { user: null })).status).toBe(401);
  expect((await request('/contacts', { user: h.identity() })).status).toBe(200);
});
test('value reads reject cross-origin requests, forged input and inaccessible fields', async () => {
  expect(
    (
      await request('/salesforce/record-fields', {
        method: 'POST',
        body: selection(),
        headers: { origin: 'https://evil.invalid' },
      })
    ).status,
  ).toBe(403);
  for (const body of [
    selection({ objectName: 'Lead WHERE Id != null' }),
    selection({ fieldNames: ['Name FROM User'] }),
    { ...selection(), value: 'forged' },
  ]) {
    expect(
      (await request('/salesforce/record-fields', { method: 'POST', body }))
        .status,
    ).toBe(400);
  }
  for (const field of ['Forbidden__c', 'Unknown__c']) {
    expect(
      (
        await request('/salesforce/record-fields', {
          method: 'POST',
          body: selection({ fieldNames: [field] }),
        })
      ).status,
    ).toBe(409);
  }
  expect(queries).toHaveLength(0);
});
test('connection changes, removed permissions and missing records fail closed', async () => {
  mode = 'changed';
  expect((await request('/salesforce/fields?objectName=Lead')).status).toBe(
    409,
  );
  mode = 'denied';
  identityReads = 0;
  expect(
    (
      await request('/salesforce/record-fields', {
        method: 'POST',
        body: selection(),
      })
    ).status,
  ).toBe(409);
  mode = 'ok';
  expect(
    (
      await request('/salesforce/record-fields', {
        method: 'POST',
        body: selection({ recordId: id('00Q', 9) }),
      })
    ).status,
  ).toBe(409);
  expect(
    (
      await request('/salesforce/record-fields', {
        method: 'POST',
        body: selection({ organizationId: id('00D', 9) }),
      })
    ).status,
  ).toBe(409);
});
async function sequenceWithFields(body) {
  const created = await request('/sequences', {
    method: 'POST',
    body: {
      name: 'Dynamic field fixture',
      steps: [
        {
          subject: '{{Lead.Title}} at {{COMPANY}}',
          body,
          bodyHtml: `<p>${body}</p>`,
          delayHours: 0,
        },
      ],
    },
  });
  expect(created.status).toBe(201);
  const sequence = await created.json();
  expect(
    (
      await request(`/sequences/${sequence.id}`, {
        method: 'PATCH',
        body: { status: 'active' },
      })
    ).status,
  ).toBe(200);
  return sequence;
}
test('custom and standard sequence fields render separately for every selected Lead', async () => {
  const sequence = await sequenceWithFields(
    '{{Lead.Amount__c}} {{Lead.Flag__c}} {{Lead.Notes__c}}',
  );
  const response = await request('/salesforce/leads/enroll', {
    method: 'POST',
    body: {
      sequenceId: sequence.id,
      organizationId: id('00D'),
      leadIds: [id('00Q'), id('00Q', 2)],
      permissionConfirmed: true,
    },
  });
  expect(response.status).toBe(200);
  const snapshots = (
    await h.sql(
      'SELECT steps FROM glyph_sequence_enrollments ORDER BY contact_email',
    )
  ).rows;
  expect(snapshots[0].steps[0].subject).toBe('Engineer 1 at Company 1');
  expect(snapshots[1].steps[0].subject).toBe('Engineer 2 at Company 2');
  expect(snapshots[0].steps[0].body).toBe('0 false Line one\nLine two');
  expect(snapshots[0].steps[0].bodyHtml).toContain('Line one<br');
});
test('unknown or missing custom fields block enrollment without committing Contacts', async () => {
  for (const field of ['Unknown__c', 'Missing__c']) {
    const sequence = await sequenceWithFields(`{{Lead.${field}}}`);
    const response = await request('/salesforce/leads/enroll', {
      method: 'POST',
      body: {
        sequenceId: sequence.id,
        organizationId: id('00D'),
        leadIds: [id('00Q')],
        permissionConfirmed: true,
      },
    });
    expect(response.status).toBe(409);
  }
  expect(
    (await h.sql('SELECT count(*)::int AS n FROM glyph_contacts')).rows[0].n,
  ).toBe(0);
});
test('fallback preview matches frozen per-Lead enrollment copy and reads custom fallback fields', async () => {
  mode = 'blank-first';
  const sequence = await sequenceWithFields(
    'Hey {{Lead.FirstName ?? Lead.Company + " Team"}}, {{Lead.Missing__c ?? Lead.Extra_100__c}}',
  );
  const preview = await request('/salesforce/leads/preview', {
    method: 'POST',
    body: {
      sequenceId: sequence.id,
      organizationId: id('00D'),
      leadId: id('00Q'),
    },
  });
  expect(preview.status).toBe(200);
  const expected = 'Hey Company 1 Team, Beyond the first hundred';
  expect((await preview.json()).steps[0].body).toBe(expected);
  const response = await request('/salesforce/leads/enroll', {
    method: 'POST',
    body: {
      sequenceId: sequence.id,
      organizationId: id('00D'),
      leadIds: [id('00Q'), id('00Q', 2)],
      permissionConfirmed: true,
    },
  });
  expect(response.status).toBe(200);
  mode = 'ok';
  const snapshots = (
    await h.sql(
      'SELECT steps FROM glyph_sequence_enrollments ORDER BY contact_email',
    )
  ).rows;
  expect(snapshots[0].steps[0].body).toBe(expected);
  expect(snapshots[0].steps[0].bodyHtml).toContain('Company 1 Team');
  expect(snapshots[1].steps[0].body).toBe(
    'Hey First 2, Beyond the first hundred',
  );
  expect(queries.some((query) => query.includes('Extra_100__c'))).toBe(true);
});
test('literal fallback previews do not import Contacts or create enrollments', async () => {
  const sequence = await sequenceWithFields(
    'Hey {{Lead.Missing__c ?? "there"}},',
  );
  const response = await request('/salesforce/leads/preview', {
    method: 'POST',
    body: {
      sequenceId: sequence.id,
      organizationId: id('00D'),
      leadId: id('00Q'),
    },
  });
  expect(response.status).toBe(200);
  expect((await response.json()).steps[0].body).toBe('Hey there,');
  expect(
    (await h.sql('SELECT count(*)::int AS n FROM glyph_contacts')).rows[0].n,
  ).toBe(0);
  expect(
    (await h.sql('SELECT count(*)::int AS n FROM glyph_sequence_enrollments'))
      .rows[0].n,
  ).toBe(0);
});
test('unknown, unreadable or empty fallback fields fail the whole batch without importing anyone', async () => {
  for (const [expression, providerMode] of [
    ['{{Lead.FirstName ?? Lead.Unknown__c}}', 'ok'],
    ['{{Lead.FirstName ?? Lead.Forbidden__c}}', 'ok'],
    ['{{Lead.Missing__c ?? Lead.FirstName + " Team"}}', 'blank-first'],
  ]) {
    mode = providerMode;
    const sequence = await sequenceWithFields(expression);
    const response = await request('/salesforce/leads/enroll', {
      method: 'POST',
      body: {
        sequenceId: sequence.id,
        organizationId: id('00D'),
        leadIds: [id('00Q'), id('00Q', 2)],
        permissionConfirmed: true,
      },
    });
    expect(response.status).toBe(409);
  }
  expect(
    (await h.sql('SELECT count(*)::int AS n FROM glyph_contacts')).rows[0].n,
  ).toBe(0);
  expect(
    (await h.sql('SELECT count(*)::int AS n FROM glyph_sequence_enrollments'))
      .rows[0].n,
  ).toBe(0);
});
