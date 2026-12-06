import { beforeAll, beforeEach, afterAll, expect, test, vi } from 'vitest';
import {
  serviceHarness,
  edge,
  json,
  defaultProvider,
  gmailConnections,
  mailbox,
} from './helpers/service-harness.mjs';
import { fixtureId } from '../lib/database-fixture.mjs';

const originalAdmins = process.env.GLYPH_ADMIN_EMAILS;
const id = (prefix, n = 1) => prefix + String(n).padStart(12, '0') + 'AAA';
const record = (n = 1, extra = {}) => ({
  Id: id('00Q', n),
  FirstName: 'Lead',
  LastName: `Person ${n}`,
  Email: `salesforce-${n}@example.invalid`,
  Company: 'Fixture company',
  IsConverted: false,
  HasOptedOutOfEmail: false,
  ...extra,
});
let h, sequence, rows, mode, org, admin, queries, identityReads;
function provider(integration, path, options) {
  if (integration !== 'salesforce')
    return defaultProvider(integration, path, options);
  if (options.method !== 'GET')
    throw new Error('Salesforce must remain read-only');
  if (mode === 'offline') return json({}, 503);
  if (path === '/services/oauth2/userinfo') {
    identityReads++;
    return json({
      organization_id:
        mode === 'changed' && identityReads > 1 ? id('00D', 2) : org,
      user_id: id('005'),
    });
  }
  if (path.includes('/query?')) return leadQuery(path);
  throw new Error('Unexpected Salesforce read');
}

function leadQuery(path) {
  const query = new URL(path, 'https://fixture.invalid').searchParams.get('q');
  queries.push(query);
  if (mode === 'revoked') admin = false;
  let selected = rows;
  if (query.includes('Id IN'))
    selected = rows.filter((row) => query.includes(`'${row.Id}'`));
  const cursor = query.match(/Id > '(00Q[a-zA-Z0-9]+)'/)?.[1];
  if (cursor) selected = selected.filter((row) => row.Id > cursor);
  const search = query.match(/Name LIKE '%((?:\\.|[^'\\])*)%'/)?.[1];
  if (search !== undefined) {
    const term = search.replace(/\\(.)/g, '$1').toLowerCase();
    selected = selected.filter((row) =>
      `${row.FirstName ?? ''} ${row.LastName ?? ''} ${row.Email ?? ''} ${row.Company ?? ''}`
        .toLowerCase()
        .includes(term),
    );
  }
  return json({
    records: selected.slice(0, query.includes('LIMIT 26') ? 26 : 50),
    done: mode !== 'partial',
  });
}
const request = (path, options = {}) =>
  h.request(path, { user: 'system_admin', ...options });
const payload = (extra = {}) => ({
  sequenceId: sequence.id,
  organizationId: id('00D'),
  leadIds: [id('00Q')],
  permissionConfirmed: true,
  ...extra,
});
const enroll = (body = payload(), options = {}) =>
  request('/salesforce/leads/enroll', { method: 'POST', body, ...options });
const totals = async () =>
  (
    await h.sql(
      'SELECT (SELECT count(*)::int FROM glyph_contacts) AS contacts, (SELECT count(*)::int FROM glyph_sequence_enrollments) AS enrollments',
    )
  ).rows[0];
beforeAll(async () => {
  process.env.GLYPH_ADMIN_EMAILS = mailbox;
  h = await serviceHarness();
});
beforeEach(async () => {
  // Only the service harness's disposable schema is reset.
  await h.sql(
    'TRUNCATE glyph_sequence_attempts, glyph_sequence_enrollments, glyph_sequences, glyph_contacts, glyph_salesforce_crm_records, glyph_salesforce_crm_sync CASCADE',
  );
  edge.now = new Date().getTime();
  rows = [record()];
  mode = 'ok';
  org = id('00D');
  admin = true;
  queries = [];
  identityReads = 0;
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
      name: 'Salesforce fixture',
      steps: [{ subject: 'Hello', body: 'Prepared copy', delayHours: 0 }],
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

test('anonymous, forged, sessionless and ordinary users cannot read shared Salesforce leads', async () => {
  for (const options of [
    { user: null },
    { user: null, headers: { 'x-owner-id': 'system_admin' } },
    { session: null },
    { user: h.identity() },
  ]) {
    const response = await request('/salesforce/leads', options);
    expect([401, 403]).toContain(response.status);
  }
  expect(edge.proxy).not.toHaveBeenCalled();
});
test('cross-origin and non-admin enrollment fails before touching Salesforce', async () => {
  expect(
    (await enroll(payload(), { headers: { origin: 'https://evil.invalid' } }))
      .status,
  ).toBe(403);
  expect((await enroll(payload(), { user: h.identity() })).status).toBe(403);
  expect(edge.proxy).not.toHaveBeenCalled();
  expect(await totals()).toEqual({ contacts: 0, enrollments: 0 });
});
test('only bounded typed search, lead IDs and explicit permission are accepted', async () => {
  expect(
    (await request(`/salesforce/leads?search=${'x'.repeat(101)}`)).status,
  ).toBe(400);
  expect((await request('/salesforce/leads?after=untrusted')).status).toBe(400);
  for (const extra of [
    { permissionConfirmed: false },
    { ownerId: 'forged' },
    { leadIds: [] },
    { leadIds: [id('00Q'), id('00Q')] },
    { leadIds: ["00Q' OR true"] },
  ])
    expect((await enroll(payload(extra))).status).toBe(400);
  expect(edge.proxy).not.toHaveBeenCalled();
});
test('search is private and read-only, and ineligible records explain why they cannot be selected', async () => {
  rows = [
    record(),
    record(2, { HasOptedOutOfEmail: true }),
    record(3, { Email: null }),
    record(4, { IsConverted: true }),
  ];
  const response = await request('/salesforce/leads?search=fixture');
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  const page = await response.json();
  expect(page.leads.map((lead) => !!lead.disabledReason)).toEqual([
    false,
    true,
    true,
    true,
  ]);
  expect(page.leads[0]).toMatchObject({
    company: 'Fixture company',
    email: 'salesforce-1@example.invalid',
  });
  expect(await totals()).toEqual({ contacts: 0, enrollments: 0 });
});
test('keyset pagination returns 25 leads and a next cursor rather than truncating the directory', async () => {
  rows = Array.from({ length: 26 }, (_, i) => record(i + 1));
  const first = await (await request('/salesforce/leads')).json();
  expect(first.leads).toHaveLength(25);
  expect(first.nextAfter).toBe(id('00Q', 25));
  const next = await (
    await request(`/salesforce/leads?after=${first.nextAfter}`)
  ).json();
  expect(next.leads).toHaveLength(1);
  expect(next.nextAfter).toBeNull();
  expect(queries[1]).toContain(`Id > '${id('00Q', 25)}'`);
});

async function seedMirror(organizationId = id('00D')) {
  await h.sql(
    `INSERT INTO glyph_salesforce_crm_sync
      (object_type, organization_id, user_id, last_success_at, error_code, next_at)
      VALUES ('Lead', $1, $2, now() - interval '1 hour', 'rate_limited:1800', now() + interval '30 minutes')`,
    [organizationId, id('005')],
  );
  await h.sql(
    `INSERT INTO glyph_salesforce_crm_records
      (organization_id, object_type, salesforce_id, name, email, company, converted, opted_out, run_id)
      SELECT $1, 'Lead', '00Q' || lpad(n::text, 12, '0') || 'AAA',
        'Saved Person ' || n, 'saved-' || n || '@example.invalid', 'Saved Co',
        false, CASE WHEN n=2 THEN true WHEN n=3 THEN null ELSE false END, 'fixture'
      FROM generate_series(1, 26) n`,
    [organizationId],
  );
}

test('saved Leads remain searchable and paginated during cooldown without any provider requests', async () => {
  await seedMirror();
  const firstResponse = await request('/salesforce/leads?source=mirror');
  expect(firstResponse.status).toBe(200);
  const first = await firstResponse.json();
  expect(first).toMatchObject({ source: 'mirror', mirrorPartial: false });
  expect(first.leads).toHaveLength(25);
  expect(first.lastCompleteSyncAt).toBeTruthy();
  expect(first.quotaRetryAt).toBeTruthy();
  expect(first.leads[0]).toMatchObject({
    displayName: 'Saved Person 1',
    firstName: '',
    lastName: '',
  });
  expect(first.leads[1].disabledReason).toContain('opted out');
  expect(first.leads[2].disabledReason).toContain('unknown');
  const next = await (
    await request(`/salesforce/leads?source=mirror&after=${first.nextAfter}`)
  ).json();
  expect(next.leads).toHaveLength(1);
  const search = await (
    await request(
      '/salesforce/leads?source=mirror&search=saved-26%40example.invalid',
    )
  ).json();
  expect(search.leads.map((lead) => lead.id)).toEqual([id('00Q', 26)]);
  expect(edge.proxy).not.toHaveBeenCalled();
  expect(await totals()).toEqual({ contacts: 0, enrollments: 0 });
});

test('live reads explain quota holds with 429 and Retry-After, without bypassing the cooldown', async () => {
  await seedMirror();
  const response = await request('/salesforce/leads');
  expect(response.status).toBe(429);
  expect(Number(response.headers.get('retry-after'))).toBeGreaterThan(0);
  expect(await response.json()).toMatchObject({ code: 'rate_limited' });
  expect(edge.proxy).not.toHaveBeenCalled();
  expect((await enroll()).status).toBe(429);
  expect(await totals()).toEqual({ contacts: 0, enrollments: 0 });
});

test('mirror reads retain administrator access and current organization boundaries', async () => {
  await seedMirror();
  expect(
    (await request('/salesforce/leads?source=mirror', { user: h.identity() }))
      .status,
  ).toBe(403);
  await h.sql(
    "UPDATE glyph_salesforce_crm_sync SET organization_id = $1, last_success_at = null, cursor = 'partial' WHERE object_type = 'Lead'",
    [id('00D', 2)],
  );
  const page = await (await request('/salesforce/leads?source=mirror')).json();
  expect(page.leads).toEqual([]);
  expect(page).toMatchObject({
    organizationId: id('00D', 2),
    mirrorPartial: true,
    lastCompleteSyncAt: null,
  });
  expect(edge.proxy).not.toHaveBeenCalled();
});

test('missing mirrors fail explicitly without falling back to live provider reads', async () => {
  const response = await request('/salesforce/leads?source=mirror');
  expect(response.status).toBe(503);
  expect(await response.json()).toMatchObject({ code: 'mirror_unavailable' });
  expect(edge.proxy).not.toHaveBeenCalled();
});

test('a selectable saved Lead cannot bypass a new live opt-out at enrollment', async () => {
  await seedMirror();
  const page = await (await request('/salesforce/leads?source=mirror')).json();
  expect(page.leads[0].disabledReason).toBeNull();
  // Release only the disposable fixture hold; never change a real provider hold.
  await h.sql(
    'UPDATE glyph_salesforce_crm_sync SET error_code = null, next_at = now()',
  );
  rows[0].HasOptedOutOfEmail = true;
  expect((await enroll()).status).toBe(409);
  expect(queries).toHaveLength(1);
  expect(await totals()).toEqual({ contacts: 0, enrollments: 0 });
});
test('SOQL search treats quotes and LIKE wildcards as data', async () => {
  const response = await request(
    `/salesforce/leads?search=${encodeURIComponent("O'Reilly%_")}`,
  );
  expect(response.status).toBe(200);
  expect(queries[0]).toContain("LIKE '%O\\'Reilly\\%\\_%'");
  expect(queries[0]).toContain('ORDER BY Id ASC LIMIT 26');
});
test('browsing continues beyond 50 results without repeats or missing leads', async () => {
  rows = Array.from({ length: 101 }, (_, i) => record(i + 1));
  const seen = [];
  let after;
  for (let pageNumber = 0; pageNumber < 6; pageNumber++) {
    const response = await request(
      `/salesforce/leads${after ? `?after=${after}` : ''}`,
    );
    expect(response.status).toBe(200);
    const page = await response.json();
    seen.push(...page.leads.map((lead) => lead.id));
    after = page.nextAfter;
    if (!after) break;
  }
  expect(after).toBeNull();
  expect(seen).toEqual(rows.map((row) => row.Id));
  expect(new Set(seen).size).toBe(101);
  expect(await totals()).toEqual({ contacts: 0, enrollments: 0 });
});
test('search finds a lead outside the first 50 results without loading earlier pages', async () => {
  rows = Array.from({ length: 101 }, (_, i) => record(i + 1));
  const response = await request(
    '/salesforce/leads?search=salesforce-101%40example.invalid',
  );
  expect(response.status).toBe(200);
  const page = await response.json();
  expect(page.leads.map((lead) => lead.id)).toEqual([id('00Q', 101)]);
  expect(page.nextAfter).toBeNull();
  expect(queries).toHaveLength(1);
  expect(queries[0]).not.toContain('Id >');
  expect(await totals()).toEqual({ contacts: 0, enrollments: 0 });
});
test('selected leads import and enroll atomically without overwriting existing or foreign contacts', async () => {
  rows = [record(), record(2)];
  const existing = fixtureId();
  await h.sql(
    "INSERT INTO glyph_contacts(id,owner_id,first_name,last_name,email,email_suffix) VALUES($1,'system_admin','Keep','Name','salesforce-1@example.invalid','example.invalid'),($2,'foreign','Private','Original','salesforce-2@example.invalid','example.invalid')",
    [existing, fixtureId()],
  );
  const response = await enroll(
    payload({ leadIds: rows.map((row) => row.Id) }),
  );
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    imported: 1,
    enrolled: 2,
    skipped: 0,
  });
  const saved = (
    await h.sql('SELECT first_name,last_name FROM glyph_contacts WHERE id=$1', [
      existing,
    ])
  ).rows[0];
  expect(saved).toEqual({ first_name: 'Keep', last_name: 'Name' });
  const enrolled = (await h.sql('SELECT * FROM glyph_sequence_enrollments'))
    .rows;
  expect(enrolled.every((row) => row.owner_id === 'system_admin')).toBe(true);
  expect(
    enrolled.every(
      (row) => new Date(row.next_at).getTime() >= edge.now + 60000,
    ),
  ).toBe(true);
  expect(enrolled[0].steps).toEqual(sequence.steps);
  expect(
    edge.proxy.mock.calls.every(
      ([connector, , init]) =>
        connector !== 'salesforce' || init.method === 'GET',
    ),
  ).toBe(true);
  expect(
    edge.proxy.mock.calls.some(([, path]) => path.includes('/messages/send')),
  ).toBe(false);
});
test('repeated selection and duplicate Salesforce email addresses do not duplicate enrollment', async () => {
  rows = [record(), record(2, { Email: 'SALESFORCE-1@example.invalid' })];
  const body = payload({ leadIds: rows.map((row) => row.Id) });
  expect(await (await enroll(body)).json()).toEqual({
    imported: 1,
    enrolled: 1,
    skipped: 1,
  });
  expect(await (await enroll(body)).json()).toEqual({
    imported: 0,
    enrolled: 0,
    skipped: 2,
  });
  expect(await totals()).toEqual({ contacts: 1, enrollments: 1 });
});
for (const change of [
  { HasOptedOutOfEmail: true },
  { IsConverted: true },
  { Email: null },
  { Email: 'bad email' },
]) {
  test(`enrollment rechecks lead eligibility: ${Object.keys(change).join(',')} ${String(Object.values(change)[0])}`, async () => {
    expect((await request('/salesforce/leads')).status).toBe(200);
    rows = [record(1, change)];
    expect((await enroll()).status).toBe(409);
    expect(await totals()).toEqual({ contacts: 0, enrollments: 0 });
  });
}
for (const failure of ['changed', 'partial', 'offline', 'revoked']) {
  test(`provider ${failure} cannot commit imported contacts or enrollment`, async () => {
    mode = failure;
    expect([409, 503]).toContain((await enroll()).status);
    expect(await totals()).toEqual({ contacts: 0, enrollments: 0 });
  });
}
test('missing leads or a changed organization cannot be replaced with forged email/name fields', async () => {
  expect((await enroll(payload({ organizationId: id('00D', 2) }))).status).toBe(
    409,
  );
  rows = [];
  expect((await enroll()).status).toBe(409);
  expect(await totals()).toEqual({ contacts: 0, enrollments: 0 });
});
test('foreign sequences, paused sequences and Preview reject before provider reads', async () => {
  expect((await enroll(payload({ sequenceId: fixtureId() }))).status).toBe(404);
  expect(
    (
      await enroll(payload(), {
        headers: {
          origin: 'https://workspace.replit.dev',
          'x-forwarded-host': 'workspace.replit.dev',
        },
      })
    ).status,
  ).toBe(409);
  await request(`/sequences/${sequence.id}`, {
    method: 'PATCH',
    body: { status: 'paused' },
  });
  expect((await enroll()).status).toBe(409);
  expect(edge.proxy).not.toHaveBeenCalled();
});
test('mailbox failure and self-enrollment roll back contact imports too', async () => {
  rows = [record(1, { Email: mailbox })];
  expect((await enroll()).status).toBe(400);
  expect(await totals()).toEqual({ contacts: 0, enrollments: 0 });
  rows = [record()];
  edge.connections.mockResolvedValue([]);
  expect((await enroll()).status).toBe(409);
  expect(await totals()).toEqual({ contacts: 0, enrollments: 0 });
});
const personalizedSteps = [
  {
    subject: "{{COMPANY}}'s launch",
    body: 'Hey {{First name}} at {{Company}}',
    bodyHtml: '<p>Hey <strong>{{First name}}</strong> at {{COMPANY}}</p>',
    delayHours: 0,
  },
  {
    subject: 'Following up with {{Full name}}',
    body: '{{Email}} at {{COMPANY}}',
    delayHours: 24,
  },
];
async function savePersonalizedSteps(steps = personalizedSteps) {
  const response = await request(`/sequences/${sequence.id}`, {
    method: 'PATCH',
    body: { steps },
  });
  expect(response.status).toBe(200);
}
test('personalized saved-copy preview works in Preview without Gmail or enrollment', async () => {
  await savePersonalizedSteps();
  edge.connections.mockResolvedValue([]);
  const response = await request('/salesforce/leads/preview', {
    method: 'POST',
    body: { sequenceId: sequence.id, organizationId: org, leadId: id('00Q') },
    headers: {
      origin: 'https://workspace.replit.dev',
      'x-forwarded-host': 'workspace.replit.dev',
    },
  });
  expect(response.status).toBe(200);
  const preview = await response.json();
  expect(preview.steps[0].subject).toBe("Fixture company's launch");
  expect(preview.steps[0].bodyHtml).toContain('<strong>Lead</strong>');
  expect(preview.steps[1].body).toBe(
    'salesforce-1@example.invalid at Fixture company',
  );
  expect(await totals()).toEqual({ contacts: 0, enrollments: 0 });
});
test('personalized preview requires trusted origin, administrator access and sequence ownership', async () => {
  const body = {
    sequenceId: sequence.id,
    organizationId: org,
    leadId: id('00Q'),
  };
  for (const [options, status] of [
    [{ user: null }, 401],
    [{ user: h.identity() }, 403],
    [{ headers: { origin: 'https://evil.invalid' } }, 403],
  ]) {
    expect(
      (
        await request('/salesforce/leads/preview', {
          method: 'POST',
          body,
          ...options,
        })
      ).status,
    ).toBe(status);
  }
  expect(
    (
      await request('/salesforce/leads/preview', {
        method: 'POST',
        body: { ...body, sequenceId: fixtureId() },
      })
    ).status,
  ).toBe(404);
  expect(
    (
      await request('/salesforce/leads/preview', {
        method: 'POST',
        body: { ...body, email: 'forged@example.invalid' },
      })
    ).status,
  ).toBe(400);
  expect(await totals()).toEqual({ contacts: 0, enrollments: 0 });
});
test('each Salesforce recipient gets a frozen personalized snapshot without overwriting Contacts', async () => {
  rows = [
    record(1, { FirstName: 'Ada', Company: 'Engine One' }),
    record(2, { FirstName: 'Grace', Company: 'Engine Two' }),
  ];
  await savePersonalizedSteps();
  const existing = fixtureId();
  await h.sql(
    "INSERT INTO glyph_contacts(id,owner_id,first_name,last_name,email,email_suffix) VALUES($1,'system_admin','Keep','Original','salesforce-1@example.invalid','example.invalid')",
    [existing],
  );
  expect(
    (await enroll(payload({ leadIds: rows.map((row) => row.Id) }))).status,
  ).toBe(200);
  const snapshots = (
    await h.sql(
      'SELECT contact_email,steps FROM glyph_sequence_enrollments ORDER BY contact_email',
    )
  ).rows;
  expect(snapshots[0].steps[0].body).toBe('Hey Ada at Engine One');
  expect(snapshots[1].steps[0].body).toBe('Hey Grace at Engine Two');
  expect(snapshots[1].steps[1].body).toBe(
    'salesforce-2@example.invalid at Engine Two',
  );
  rows[0].Company = 'Changed later';
  const frozen = (
    await h.sql(
      'SELECT steps FROM glyph_sequence_enrollments WHERE contact_email=$1',
      ['salesforce-1@example.invalid'],
    )
  ).rows[0];
  expect(frozen.steps[0].subject).toBe("Engine One's launch");
  expect(
    (
      await h.sql('SELECT first_name FROM glyph_contacts WHERE id=$1', [
        existing,
      ])
    ).rows[0].first_name,
  ).toBe('Keep');
});
test('missing Salesforce company blocks the entire batch and rolls back new Contacts', async () => {
  rows = [record(), record(2, { Company: null })];
  await savePersonalizedSteps();
  const response = await enroll(
    payload({ leadIds: rows.map((row) => row.Id) }),
  );
  expect(response.status).toBe(409);
  expect((await response.json()).error).toMatch(/missing company/i);
  expect(await totals()).toEqual({ contacts: 0, enrollments: 0 });
});
test('enrollment diagnostics classify blockers without logging copy or provider errors', async () => {
  const { logEnrollmentRejection } =
    await import('../../artifacts/api-server/src/lib/sequence-enrollment-diagnostics.ts');
  const { SequenceError } =
    await import('../../artifacts/api-server/src/lib/sequences.ts');
  const { SalesforceError } =
    await import('../../artifacts/api-server/src/lib/salesforce-provider.ts');
  const warn = vi.fn();
  const cases = [
    [
      new SequenceError(409, 'private copy', 'personalization'),
      'personalization',
    ],
    [new SequenceError(409, 'private mailbox', 'mailbox'), 'mailbox'],
    [new SalesforceError('field_not_readable'), 'salesforce_field_access'],
    [new SalesforceError('private provider response'), 'salesforce_validation'],
    [new Error('private SQL or provider response'), 'unknown'],
  ];
  for (const [error, category] of cases) {
    logEnrollmentRejection({ warn }, error, 'salesforce_leads');
    expect(warn.mock.lastCall).toEqual([
      { source: 'salesforce_leads', category },
      'Sequence enrollment rejected',
    ]);
  }
});
test('missing personalization logs a categorical reason while keeping the batch atomic', async () => {
  const diagnostics =
    await import('../../artifacts/api-server/src/lib/sequence-enrollment-diagnostics.ts');
  const rejection = vi.spyOn(diagnostics, 'logEnrollmentRejection');
  try {
    rows = [record(1, { Company: null })];
    await savePersonalizedSteps();
    expect((await enroll()).status).toBe(409);
    expect(rejection).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ reason: 'personalization' }),
      'salesforce_leads',
    );
    expect(await totals()).toEqual({ contacts: 0, enrollments: 0 });
  } finally {
    rejection.mockRestore();
  }
});
test('ambiguous duplicate addresses cannot silently choose different Salesforce personalization', async () => {
  rows = [
    record(),
    record(2, { Email: record().Email, Company: 'Another company' }),
  ];
  await savePersonalizedSteps();
  const response = await enroll(
    payload({ leadIds: rows.map((row) => row.Id) }),
  );
  expect(response.status).toBe(409);
  expect((await response.json()).error).toMatch(/different personalized copy/);
  expect(await totals()).toEqual({ contacts: 0, enrollments: 0 });
});
test('unknown fields and placeholders in links are rejected when sequence copy is saved', async () => {
  for (const patch of [
    { body: 'Hi {{Invalid field}}' },
    { bodyHtml: '<a href="https://example.invalid/{{COMPANY}}">Click</a>' },
  ]) {
    const response = await request(`/sequences/${sequence.id}`, {
      method: 'PATCH',
      body: { steps: [{ ...personalizedSteps[0], ...patch }] },
    });
    expect(response.status).toBe(400);
  }
});
test('actual MIME submission uses each Salesforce recipient snapshot and retains tracking', async () => {
  rows = [
    record(1, { FirstName: 'Ada', Company: 'EngineOne' }),
    record(2, { FirstName: 'Grace', Company: 'EngineTwo' }),
  ];
  await savePersonalizedSteps();
  expect(
    (await enroll(payload({ leadIds: rows.map((row) => row.Id) }))).status,
  ).toBe(200);
  const sent = [];
  edge.proxy.mockImplementation((integration, path, options) => {
    if (integration !== 'salesforce' && path.endsWith('/messages/send')) {
      const mime = Buffer.from(
        JSON.parse(options.body).raw,
        'base64url',
      ).toString();
      sent.push({
        subject: Buffer.from(
          mime.match(/Subject: =\?UTF-8\?B\?([^?]+)\?=/)[1],
          'base64',
        ).toString(),
        html: Buffer.from(
          mime
            .match(
              /Content-Type: text\/html[^]*?base64\r\n\r\n([^]*?)\r\n--/,
            )[1]
            .replaceAll('\r\n', ''),
          'base64',
        ).toString(),
      });
      return json({ id: `personalized-fixture-${sent.length}` });
    }
    return provider(integration, path, options);
  });
  const { runSequenceBatch } =
    await import('../../artifacts/api-server/src/lib/sequence-worker.ts');
  edge.now += 65_000;
  await runSequenceBatch(edge.now, () => false);
  edge.now += 65_000;
  await runSequenceBatch(edge.now, () => false);
  expect(sent).toHaveLength(2);
  expect(
    sent.some(
      (mime) =>
        mime.subject === "EngineOne's launch" && mime.html.includes('Ada'),
    ),
  ).toBe(true);
  expect(
    sent.some(
      (mime) =>
        mime.subject === "EngineTwo's launch" && mime.html.includes('Grace'),
    ),
  ).toBe(true);
  expect(
    sent.every(
      (mime) => !mime.html.includes('{{') && mime.html.includes('/t/'),
    ),
  ).toBe(true);
  const tracking = (
    await h.sql('SELECT track_opens,track_clicks FROM glyph_messages')
  ).rows;
  expect(tracking.every((row) => row.track_opens && row.track_clicks)).toBe(
    true,
  );
});
test.each([
  { label: 'legacy', steps: personalizedSteps },
  {
    label: 'fallback',
    steps: [
      {
        ...personalizedSteps[0],
        subject: 'Hello',
        body: 'Hey {{First name ?? "there"}}',
        bodyHtml: '<p>Hey {{First name ?? "there"}}</p>',
      },
    ],
  },
])(
  '$label enrollments with unresolved placeholders stop before creating or sending a message',
  async ({ steps }) => {
    expect((await enroll()).status).toBe(200);
    await h.sql('UPDATE glyph_sequence_enrollments SET steps=$1::jsonb', [
      JSON.stringify(steps),
    ]);
    const { runSequenceBatch } =
      await import('../../artifacts/api-server/src/lib/sequence-worker.ts');
    edge.now += 65_000;
    await runSequenceBatch(edge.now, () => false);
    expect(
      (await h.sql('SELECT status FROM glyph_sequence_enrollments')).rows[0]
        .status,
    ).toBe('paused');
    expect(
      (await h.sql('SELECT count(*)::int AS n FROM glyph_sequence_attempts'))
        .rows[0].n,
    ).toBe(0);
    expect(
      edge.proxy.mock.calls.some(([, path]) => path.endsWith('/messages/send')),
    ).toBe(false);
  },
);
