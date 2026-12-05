import { beforeAll, beforeEach, afterAll, expect, test } from 'vitest';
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
const reportId = id('00O');
const org = id('00D');
let h, sequence, report, leads, contacts, mode, admin, identities, parseReport;
const row = (lead, contact) => ({
  dataCells: [{ value: lead }, { value: contact }],
});
function result(rows = [row(id('00Q'), null), row(null, id('003'))]) {
  return {
    allData: true,
    hasDetailRows: true,
    reportMetadata: {
      id: reportId,
      name: 'Selected sales prospects',
      reportFormat: 'TABULAR',
      detailColumns: ['LEAD_ID', 'CONTACT_ID'],
    },
    reportExtendedMetadata: {
      detailColumnInfo: {
        LEAD_ID: { entityColumnName: 'Lead.Id' },
        CONTACT_ID: { entityColumnName: 'Contact.Id' },
      },
    },
    factMap: { 'T!T': { rows } },
  };
}
function provider(integration, path, options) {
  if (integration !== 'salesforce')
    return defaultProvider(integration, path, options);
  if (options.method !== 'GET')
    throw new Error('Report enrollment must never write Salesforce');
  if (mode === 'offline') return json({}, 503);
  if (path === '/services/oauth2/userinfo') {
    return reportIdentity();
  }
  if (path.includes('/analytics/reports/'))
    return mode === 'denied' ? json({}, 403) : json(report);
  if (path.endsWith('/describe')) return reportObjectDescribe(path);
  if (path.includes('/query?')) return reportSourceQuery(path);
  throw new Error('Unexpected Salesforce report request');
}

function reportIdentity() {
  identities++;
  return json({
    organization_id:
      mode === 'org-change' && identities > 1 ? id('00D', 2) : org,
    user_id:
      mode === 'user-change' && identities > 1 ? id('005', 2) : id('005'),
  });
}

function reportObjectDescribe(path) {
  const object = path.split('/').at(-2);
  const names =
    object === 'Account'
      ? ['Id', 'Name']
      : [
          'Id',
          'FirstName',
          'LastName',
          'Email',
          'Company',
          'IsConverted',
          'HasOptedOutOfEmail',
          'AccountId',
          ...(mode === 'field-denied' && object === 'Contact' ? [] : ['Title']),
        ];
  return json({
    name: object,
    label: object,
    queryable: true,
    fields: names.map((name) => ({ name, label: name, type: 'string' })),
  });
}

function reportSourceQuery(path) {
  const soql = new URL(path, 'https://fixture.invalid').searchParams.get('q');
  if (soql.includes(' FROM Report '))
    return json({
      done: true,
      records: [
        {
          Id: reportId,
          Name: 'Selected sales prospects',
          FolderName: 'Sales',
        },
      ],
    });
  const source = soql.includes(' FROM Contact ') ? contacts : leads;
  if (mode === 'revoked') admin = false;
  const records = source.filter(
    (record) =>
      soql.includes(`'${record.Id}'`) ||
      soql.includes(`'${record.Id.slice(0, 15)}'`),
  );
  return json({ records, done: mode !== 'partial-query' });
}
const request = (path, options = {}) =>
  h.request(path, { user: 'system_admin', ...options });
const page = (offset = 0, limit) =>
  request(
    `/salesforce/reports/recipients?reportId=${reportId}&organizationId=${org}&offset=${offset}${limit === undefined ? '' : `&limit=${limit}`}`,
  );
const payload = () => ({
  sequenceId: sequence.id,
  organizationId: org,
  recipientIds: [id('00Q'), id('003')],
  fingerprint: parseReport(report, reportId).fingerprint,
  permissionConfirmed: true,
});
const enroll = (body = payload(), options = {}) =>
  request(`/salesforce/reports/${reportId}/enroll`, {
    method: 'POST',
    body,
    ...options,
  });
const counts = async () =>
  (
    await h.sql(
      'SELECT (SELECT count(*)::int FROM glyph_contacts) AS contacts,(SELECT count(*)::int FROM glyph_sequence_enrollments) AS enrollments',
    )
  ).rows[0];

function fillReport(count) {
  const lead = leads[0],
    contact = contacts[0];
  leads = Array.from({ length: Math.ceil(count / 2) }, (_unused, index) => ({
    ...lead,
    Id: id('00Q', index + 1),
    Email: `report-lead-${index}@example.invalid`,
  }));
  contacts = Array.from(
    { length: Math.floor(count / 2) },
    (_unused, index) => ({
      ...contact,
      Id: id('003', index + 1),
      Email: `report-contact-${index}@example.invalid`,
    }),
  );
  report = result([
    ...leads.map((lead) => row(lead.Id, null)),
    ...contacts.map((contact) => row(null, contact.Id)),
  ]);
  return [...leads, ...contacts].map((record) => record.Id);
}

beforeAll(async () => {
  process.env.GLYPH_ADMIN_EMAILS = mailbox;
  h = await serviceHarness();
  ({ parseSalesforceReport: parseReport } =
    await import('../../artifacts/api-server/src/lib/salesforce-report-results.ts'));
});
beforeEach(async () => {
  await h.sql(
    'TRUNCATE glyph_sequence_attempts,glyph_sequence_enrollments,glyph_sequences,glyph_contacts CASCADE',
  );
  edge.now = Date.now();
  mode = 'ok';
  admin = true;
  identities = 0;
  report = result();
  leads = [
    {
      Id: id('00Q'),
      FirstName: 'Ada',
      LastName: 'Lead',
      Email: 'ada@example.invalid',
      Company: 'Lead company',
      IsConverted: false,
      HasOptedOutOfEmail: false,
      Title: 'Lead title',
    },
  ];
  contacts = [
    {
      Id: id('003'),
      FirstName: 'Grace',
      LastName: 'Contact',
      Email: 'grace@example.invalid',
      Account: { Name: 'Contact company' },
      HasOptedOutOfEmail: false,
      Title: 'Contact title',
    },
  ];
  edge.proxy.mockReset().mockImplementation(provider);
  edge.connections.mockResolvedValue(gmailConnections());
  edge.getUser.mockImplementation(async (user) => ({
    emailAddresses: [
      {
        emailAddress:
          user === 'system_admin' && admin
            ? mailbox
            : 'ordinary@example.invalid',
        verification: { status: 'verified' },
      },
    ],
  }));
  const response = await request('/sequences', {
    method: 'POST',
    body: {
      name: 'Report enrollment fixture',
      steps: [
        {
          subject: 'Hello {{First name}}',
          body: 'A {{Lead.Title}} at {{COMPANY}}',
          delayHours: 0,
          variantB: {
            subject: 'B {{First name}}',
            body: 'B {{Lead.Title}} at {{COMPANY}}',
          },
        },
        {
          subject: 'Follow-up',
          body: 'A follow-up',
          delayHours: 1,
          variantB: { subject: 'B follow-up', body: 'B follow-up' },
        },
      ],
    },
  });
  expect(response.status).toBe(201);
  sequence = await response.json();
  expect(
    (
      await request(`/sequences/${sequence.id}`, {
        method: 'PATCH',
        body: { status: 'active' },
      })
    ).status,
  ).toBe(200);
  edge.proxy.mockClear();
});
afterAll(async () => {
  if (originalAdmins === undefined) delete process.env.GLYPH_ADMIN_EMAILS;
  else process.env.GLYPH_ADMIN_EMAILS = originalAdmins;
  await h?.close();
});

test('lists accessible reports and previews authoritative Lead/Contact detail rows without importing', async () => {
  const list = await request('/salesforce/reports?search=prospects');
  expect(list.status).toBe(200);
  expect((await list.json()).reports).toEqual([
    { id: reportId, name: 'Selected sales prospects', folder: 'Sales' },
  ]);
  const preview = await page();
  expect(preview.status).toBe(200);
  const body = await preview.json();
  expect(body.complete).toBe(true);
  expect(body.returnedRecipients).toBe(2);
  expect(body.recipients.map((record) => record.objectName).sort()).toEqual([
    'Contact',
    'Lead',
  ]);
  expect(
    body.recipients.find((record) => record.objectName === 'Contact').company,
  ).toBe('Contact company');
  expect(await counts()).toEqual({ contacts: 0, enrollments: 0 });
});

test('explicit enrollment imports both object types and freezes personalized, balanced sequence-wide variants', async () => {
  const response = await enroll();
  expect(response.status, await response.clone().text()).toBe(200);
  expect(await response.json()).toEqual({
    imported: 2,
    enrolled: 2,
    skipped: 0,
  });
  const enrollments = (
    await h.sql(
      'SELECT contact_email,steps FROM glyph_sequence_enrollments ORDER BY contact_email',
    )
  ).rows;
  expect(enrollments).toHaveLength(2);
  expect(
    new Set(enrollments.map((row) => row.steps[0].experimentVariant)).size,
  ).toBe(2);
  for (const enrollment of enrollments) {
    const first = enrollment.steps[0];
    expect(enrollment.steps[1].experimentVariant).toBe(first.experimentVariant);
    expect(enrollment.steps[1].subject).toBe(first.subject);
    expect(first.body).toBe(
      `${first.experimentVariant} ${enrollment.contact_email.startsWith('ada') ? 'Lead title at Lead company' : 'Contact title at Contact company'}`,
    );
  }
  expect(await (await enroll()).json()).toEqual({
    imported: 0,
    enrolled: 0,
    skipped: 2,
  });
  expect(
    edge.proxy.mock.calls.every(
      ([, path, options]) =>
        (options.method ?? 'GET') === 'GET' && !path.endsWith('/messages/send'),
    ),
  ).toBe(true);
});

test('existing Glyph contacts retain their identity while report fields personalize the email', async () => {
  await h.sql(
    `INSERT INTO glyph_contacts(id,owner_id,first_name,last_name,email,email_suffix) VALUES('existing-report-contact','system_admin','Preserved','Identity','ada@example.invalid','example.invalid')`,
  );
  expect((await enroll()).status).toBe(200);
  const [contact] = (
    await h.sql(
      "SELECT first_name,last_name FROM glyph_contacts WHERE id='existing-report-contact'",
    )
  ).rows;
  expect(contact).toEqual({ first_name: 'Preserved', last_name: 'Identity' });
  const [enrollment] = (
    await h.sql(
      "SELECT contact_name FROM glyph_sequence_enrollments WHERE contact_email='ada@example.invalid'",
    )
  ).rows;
  expect(enrollment.contact_name).toBe('Ada Lead');
});

test('pages report recipients without claiming all records are on the displayed page', async () => {
  fillReport(225);
  const first = await (await page()).json();
  expect(first.offset).toBe(0);
  expect(first.recipients).toHaveLength(200);
  expect(first.returnedRecipients).toBe(225);
  expect(first.nextOffset).toBe(200);
  const second = await (await page(200)).json();
  expect(second.offset).toBe(200);
  expect(second.recipients).toHaveLength(25);
  expect(second.nextOffset).toBeNull();
  expect(second.fingerprint).toBe(first.fingerprint);
});

test('returns 2,000 report recipients in one bounded selection page', async () => {
  fillReport(2000);
  const response = await page(0, 2000);
  expect(response.status).toBe(200);
  const data = await response.json();
  expect(data.recipients).toHaveLength(2000);
  expect(data.nextOffset).toBeNull();
});

test('enrolls 2,000 mixed recipients through bounded reads, without bypassing the lifetime cap', async () => {
  const recipientIds = fillReport(2000);
  const body = { ...payload(), recipientIds };
  const response = await enroll(body);
  expect(response.status, await response.clone().text()).toBe(200);
  expect(await response.json()).toEqual({
    imported: 2000,
    enrolled: 2000,
    skipped: 0,
  });
  expect(await counts()).toEqual({ contacts: 2000, enrollments: 2000 });
  const queries = edge.proxy.mock.calls.filter(
    ([integration, path]) =>
      integration === 'salesforce' && path.includes('/query?'),
  );
  expect(queries).toHaveLength(40);
  expect(
    queries.every(([, path]) => decodeURIComponent(path).endsWith('LIMIT 50')),
  ).toBe(true);
  const assigned = (
    await h.sql(
      "SELECT steps->0->>'experimentVariant' AS variant,count(*)::int AS count FROM glyph_sequence_enrollments GROUP BY variant ORDER BY variant",
    )
  ).rows;
  expect(assigned).toEqual([
    { variant: 'A', count: 1000 },
    { variant: 'B', count: 1000 },
  ]);
  expect(await (await enroll(body)).json()).toEqual({
    imported: 0,
    enrolled: 0,
    skipped: 2000,
  });
  const added = {
    ...leads[0],
    Id: id('00Q', 99999),
    Email: 'over-cap@example.invalid',
  };
  leads.push(added);
  report = result([row(added.Id, null)]);
  expect(
    (await enroll({ ...payload(), recipientIds: [added.Id] })).status,
  ).toBe(409);
  expect(await counts()).toEqual({ contacts: 2000, enrollments: 2000 });
});

test('rejects oversized pages and selections and fails ineligible reports without partial imports', async () => {
  expect((await page(0, 2001)).status).toBe(400);
  const recipientIds = fillReport(2000);
  expect(
    (
      await enroll({
        ...payload(),
        recipientIds: [...recipientIds, id('00Q', 99999)],
      })
    ).status,
  ).toBe(400);
  expect(edge.proxy).not.toHaveBeenCalled();
  fillReport(2000);
  contacts.at(-1).HasOptedOutOfEmail = true;
  const validSize = [...leads, ...contacts].map((record) => record.Id);
  expect((await enroll({ ...payload(), recipientIds: validSize })).status).toBe(
    409,
  );
  expect(await counts()).toEqual({ contacts: 0, enrollments: 0 });
});

test('mis-encoded personalization text in any batch names every affected record without enrolling', async () => {
  const recipientIds = fillReport(200);
  // UTF-8 em dash decoded as Latin-1, as produced by a mis-encoded CSV import.
  const garbled = 'Flipper One \u00e2\u0080\u0094 Multi-tool';
  Object.assign(leads[0], { Company: 'First Co', Title: garbled });
  Object.assign(leads[60], { Company: 'Second Co', Title: garbled });
  contacts[10].Title = garbled;
  const response = await enroll({ ...payload(), recipientIds });
  expect(response.status).toBe(409);
  const { error } = await response.json();
  expect(error).toMatch(/^Nothing was enrolled\. 3 selected Salesforce values/);
  expect(error).toContain('First Co (Title)');
  expect(error).toContain('Second Co (Title)');
  expect(error).toContain('Contact company (Title)');
  expect(error).not.toContain('\u0080');
  expect(await counts()).toEqual({ contacts: 0, enrollments: 0 });
});

test('Contact company fields resolve from Account and 15-character report IDs bind to authoritative records', async () => {
  const changed = await request(`/sequences/${sequence.id}`, {
    method: 'PATCH',
    body: {
      steps: [
        { subject: '{{First name}}', body: '{{Lead.Company}}', delayHours: 0 },
      ],
    },
  });
  expect(changed.status).toBe(200);
  report = result([
    row(id('00Q').slice(0, 15), null),
    row(null, id('003').slice(0, 15)),
  ]);
  expect((await enroll()).status).toBe(200);
  const snapshots = (
    await h.sql('SELECT steps FROM glyph_sequence_enrollments')
  ).rows;
  expect(snapshots.map((entry) => entry.steps[0].body).sort()).toEqual([
    'Contact company',
    'Lead company',
  ]);
});

test('conflicting copy for a shared email and revoked connector access roll back all imports', async () => {
  contacts[0].Email = leads[0].Email;
  expect((await enroll()).status).toBe(409);
  expect(await counts()).toEqual({ contacts: 0, enrollments: 0 });
  contacts[0].Email = 'grace@example.invalid';
  mode = 'revoked';
  expect((await enroll()).status).toBe(409);
  expect(await counts()).toEqual({ contacts: 0, enrollments: 0 });
});

test('changed report membership and nonmember IDs cannot authorize enrollment', async () => {
  const stale = payload();
  report = result([row(id('00Q'), null)]);
  expect((await enroll(stale)).status).toBe(409);
  const forged = { ...payload(), recipientIds: [id('00Q', 9)] };
  expect((await enroll(forged)).status).toBe(409);
  expect(await counts()).toEqual({ contacts: 0, enrollments: 0 });
});

test('converted Leads and opted-out Contacts are visible but cannot be enrolled', async () => {
  leads[0].IsConverted = true;
  contacts[0].HasOptedOutOfEmail = true;
  const response = await page();
  expect(response.status).toBe(200);
  const data = await response.json();
  expect(data.recipients.every((record) => !!record.disabledReason)).toBe(true);
  expect((await enroll()).status).toBe(409);
  expect(await counts()).toEqual({ contacts: 0, enrollments: 0 });
});

test('missing contact eligibility or personalization fields block imports and scheduling', async () => {
  mode = 'field-denied';
  expect((await enroll()).status).toBe(409);
  expect(await counts()).toEqual({ contacts: 0, enrollments: 0 });
  mode = 'ok';
  delete contacts[0].HasOptedOutOfEmail;
  expect((await enroll()).status).toBe(503);
  expect(await counts()).toEqual({ contacts: 0, enrollments: 0 });
});

test('partial report results are labelled, and malformed or unsupported detail reports fail closed', async () => {
  report.allData = false;
  expect((await (await page()).json()).complete).toBe(false);
  for (const patch of [
    { hasDetailRows: false },
    {
      reportMetadata: { ...report.reportMetadata, reportFormat: 'MULTI_BLOCK' },
    },
    {
      reportExtendedMetadata: { detailColumnInfo: {} },
      reportMetadata: { ...report.reportMetadata, detailColumns: ['EMAIL'] },
    },
  ]) {
    report = { ...result(), ...patch };
    expect((await page()).status).toBe(409);
  }
  expect(await counts()).toEqual({ contacts: 0, enrollments: 0 });
});

for (const failure of [
  'org-change',
  'user-change',
  'denied',
  'offline',
  'partial-query',
]) {
  test(`report reads fail without importing when connection or provider results are unsafe: ${failure}`, async () => {
    mode = failure;
    const response = await page();
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(await counts()).toEqual({ contacts: 0, enrollments: 0 });
  });
}

test('authentication, shared-connector role and same-origin guards run before report access', async () => {
  expect((await request('/salesforce/reports', { user: null })).status).toBe(
    401,
  );
  admin = false;
  expect((await request('/salesforce/reports')).status).toBe(403);
  expect((await page()).status).toBe(403);
  expect((await enroll()).status).toBe(403);
  admin = true;
  expect(
    (
      await enroll(payload(), {
        headers: { origin: 'https://attacker.invalid' },
      })
    ).status,
  ).toBe(403);
  expect(edge.proxy).not.toHaveBeenCalled();
});

test('Preview and foreign sequences cannot enqueue report recipients', async () => {
  const preview = await enroll(payload(), {
    headers: {
      origin: 'https://preview.replit.dev',
      'x-forwarded-host': 'preview.replit.dev',
    },
  });
  expect(preview.status).toBe(409);
  expect((await preview.json()).error).toContain('Preview');
  const other = await request('/sequences', {
    user: 'other-owner',
    method: 'POST',
    body: {
      name: 'Private sequence',
      steps: [{ subject: 'Private', body: 'Private', delayHours: 0 }],
    },
  });
  const foreign = await other.json();
  expect((await enroll({ ...payload(), sequenceId: foreign.id })).status).toBe(
    404,
  );
  expect(edge.proxy).not.toHaveBeenCalled();
  expect(await counts()).toEqual({ contacts: 0, enrollments: 0 });
});

test('validation rejects missing consent, duplicate aliases and arbitrary report paths', async () => {
  expect(
    (await enroll({ ...payload(), permissionConfirmed: false })).status,
  ).toBe(400);
  expect(
    (
      await enroll({
        ...payload(),
        recipientIds: [id('00Q'), id('00Q').slice(0, 15)],
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await request(
        `/salesforce/reports/recipients?reportId=bad&organizationId=${org}`,
      )
    ).status,
  ).toBe(400);
  expect(edge.proxy).not.toHaveBeenCalled();
});

test('report parsing deduplicates matrix detail records and accepts 15-character IDs, never email-only cells', () => {
  const matrix = result([
    row(id('00Q').slice(0, 15), null),
    row(id('00Q'), null),
  ]);
  matrix.reportMetadata.reportFormat = 'MATRIX';
  matrix.factMap['0!T'] = { rows: [row(null, id('003'))] };
  expect(parseReport(matrix, reportId).recordIds).toHaveLength(2);
  expect(() =>
    parseReport(result([row('email@example.invalid', null)]), reportId),
  ).toThrow('invalid_report_recipient');
  expect(() =>
    parseReport(
      {
        ...result(),
        reportMetadata: { ...result().reportMetadata, id: id('00O', 9) },
      },
      reportId,
    ),
  ).toThrow('report_identity_changed');
});
