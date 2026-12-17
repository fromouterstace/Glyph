import { beforeAll, afterAll, beforeEach, expect, test } from 'vitest';
import {
  serviceHarness,
  edge,
  defaultProvider,
  gmailConnections,
} from './helpers/service-harness.mjs';
import { fixtureId, messageFixture } from '../lib/database-fixture.mjs';

let h;
beforeAll(async () => {
  h = await serviceHarness();
});
beforeEach(async () => {
  await h.sql(
    'TRUNCATE glyph_contacts, glyph_companies, glyph_messages, glyph_salesforce_crm_records, glyph_salesforce_crm_sync CASCADE',
  );
  edge.now += 180_000;
  edge.proxy.mockImplementation(defaultProvider);
  edge.connections.mockResolvedValue(gmailConnections());
});
afterAll(async () => {
  await h?.close();
});

async function contact(owner, email, suffix = email.split('@')[1]) {
  const id = fixtureId();
  await h.sql(
    'INSERT INTO glyph_contacts(id,owner_id,first_name,last_name,email,email_suffix) VALUES($1,$2,$3,$4,$5,$6)',
    [id, owner, 'Known', 'Contact', email, suffix],
  );
  return id;
}
const profile = {
  name: 'Example Company',
  website: 'https://example.com/',
  socialLinks: [
    {
      platform: 'linkedin',
      url: 'https://www.linkedin.com/company/magfast/posts/?feedView=all',
    },
  ],
};

async function salesforceLead({ id, email, key, website, socialLinks }) {
  await h.sql(
    `INSERT INTO glyph_salesforce_crm_sync(object_type,organization_id)
      VALUES('Lead','company-test-org') ON CONFLICT DO NOTHING`,
  );
  await h.sql(
    `INSERT INTO glyph_salesforce_crm_records
      (organization_id,object_type,salesforce_id,name,email,company,company_name,
       company_key,company_domain,website,social_links,run_id)
      VALUES('company-test-org','Lead',$1,'Source Person',$2,'Source Company',
       'Source Company',$3,$3,$4,$5::jsonb,'company-test-run')`,
    [id, email, key, website, JSON.stringify(socialLinks)],
  );
}

test('Salesforce-only companies without websites load with non-null website flags on every sort', async () => {
  const owner = h.identity();
  for (const [id, website] of [
    ['source-1', null],
    ['source-2', ''],
  ]) {
    await salesforceLead({
      id,
      email: `${id}@source-company.com`,
      key: 'source-company.com',
      website,
      socialLinks: [],
    });
  }
  for (const sort of ['name', 'recent', 'days']) {
    const response = await h.request(`/companies?sort=${sort}`, {
      user: owner,
    });
    expect(response.status).toBe(200);
    const page = await response.json();
    expect(page.companies).toHaveLength(1);
    expect(page.companies[0]).toMatchObject({
      name: 'Source Company',
      domain: 'source-company.com',
      website: 'https://source-company.com',
      websiteSuggested: true,
      contactCount: 2,
      canEdit: false,
    });
  }
  const detail = await h.request('/companies/source-company.com', {
    user: owner,
  });
  expect(detail.status).toBe(200);
  expect((await detail.json()).salesforceContacts).toHaveLength(2);
});

test('email suffix joins existing contacts and all Salesforce company platforms without a backfill', async () => {
  const owner = h.identity();
  await contact(owner, 'glyph@source-company.com');
  const socialLinks = [
    {
      platform: 'linkedin',
      url: 'https://www.linkedin.com/company/source-company',
    },
    { platform: 'instagram', url: 'https://www.instagram.com/source-company' },
  ];
  for (const [index, link] of socialLinks.entries()) {
    await salesforceLead({
      id: `source-${index}`,
      email: `person-${index}@source-company.com`,
      key: 'different-website.com',
      website: 'https://different-website.com/',
      socialLinks: [link],
    });
  }
  const response = await h.request('/companies?search=source-company.com', {
    user: owner,
  });
  expect(response.status).toBe(200);
  const page = await response.json();
  expect(page.companies).toHaveLength(1);
  expect(page.companies[0]).toMatchObject({
    id: 'source-company.com',
    name: 'Source Company',
    website: 'https://different-website.com/',
    websiteSuggested: false,
    contactCount: 3,
    socialLinks: expect.arrayContaining(socialLinks),
  });
  const detail = await h.request('/companies/source-company.com', {
    user: owner,
  });
  expect(detail.status).toBe(200);
  expect((await detail.json()).salesforceContacts).toHaveLength(2);
  const saved = await h.request('/companies/source-company.com', {
    user: owner,
    method: 'PATCH',
    body: { name: 'Custom company name', website: '', socialLinks: [] },
  });
  expect(saved.status).toBe(200);
  expect((await saved.json()).socialLinks).toEqual(
    expect.arrayContaining(socialLinks),
  );
});

test('shared reads enforce database read-only mode and clear viewer context', async () => {
  const { withSharedReadTransaction } =
    await import('../../artifacts/api-server/src/lib/shared-read-database.ts');
  const { db } = await import('@workspace/db');
  const viewer = h.identity();
  const context = await withSharedReadTransaction(viewer, (tx) =>
    tx.execute(
      "SELECT current_setting('transaction_read_only') AS readonly, current_setting('glyph.owner_id',true) AS owner, current_setting('glyph.shared_read',true) AS shared",
    ),
  );
  expect(context.rows[0]).toEqual({
    readonly: 'on',
    owner: viewer,
    shared: 'true',
  });
  await expect(
    withSharedReadTransaction(viewer, (tx) =>
      tx.execute(
        "INSERT INTO glyph_companies(owner_id,domain,name) VALUES('readonly-test','readonly.invalid','Must not write')",
      ),
    ),
  ).rejects.toMatchObject({ cause: { code: '25006' } });
  const after = await db.execute(
    "SELECT nullif(current_setting('glyph.owner_id',true),'') AS owner, nullif(current_setting('glyph.shared_read',true),'') AS shared",
  );
  expect(after.rows[0]).toEqual({ owner: null, shared: null });
  await expect(withSharedReadTransaction('', async () => null)).rejects.toThrow(
    /authenticated/,
  );
});

test('company routes require authentication including profile writes', async () => {
  for (const path of ['/companies', '/companies/example.com'])
    expect((await h.request(path)).status).toBe(401);
  expect(
    (
      await h.request('/companies/example.com', {
        method: 'PATCH',
        body: profile,
      })
    ).status,
  ).toBe(401);
});

test('business contacts form shared domain groups and consumer addresses stay separate', async () => {
  const owner = h.identity();
  const id = await contact(owner, 'a@example.com');
  await contact(owner, 'b@example.com');
  await contact(owner, 'c@gmail.com');
  await contact(owner, 'd@sub.example.com');
  await contact(h.identity(), 'foreign@example.com');
  const page = await (await h.request('/companies', { user: owner })).json();
  expect(page.companies.map((c) => [c.domain, c.contactCount])).toEqual([
    ['example.com', 3],
    ['sub.example.com', 1],
  ]);
  const detail = await (
    await h.request('/companies/example.com', { user: owner })
  ).json();
  expect(detail.contacts.map((c) => c.id)).toContain(id);
  expect(detail.totalContacts).toBe(3);
  expect(detail.contacts.some((c) => c.canEdit === false)).toBe(true);
  expect(detail.company).toMatchObject({
    name: 'example.com',
    website: 'https://example.com',
    websiteSuggested: true,
    socialLinks: [],
    lastCommunicationAt: null,
  });
  expect(detail.contacts.every((c) => !('ownerId' in c))).toBe(true);
});

test('company directory searches by domain and sorts alphabetically, recently, and longest idle', async () => {
  const owner = h.identity();
  await contact(owner, 'old@zeta.example');
  await contact(owner, 'recent@alpha.example');
  await contact(owner, 'none@beta.example');
  for (const [domain, name] of [
    ['zeta.example', 'Alpha Company'],
    ['beta.example', 'Middle Company'],
    ['alpha.example', 'Zulu Company'],
  ]) {
    expect(
      (
        await h.request(`/companies/${domain}`, {
          user: owner,
          method: 'PATCH',
          body: { name, website: '', socialLinks: [] },
        })
      ).status,
    ).toBe(200);
  }

  const oldMessage = await messageFixture(h.sql, {
    ownerId: owner,
    recipientEmail: 'old@zeta.example',
    status: 'sent',
  });
  const recentMessage = await messageFixture(h.sql, {
    ownerId: owner,
    recipientEmail: 'recent@alpha.example',
    status: 'sent',
  });
  const oldAt = new Date(edge.now - 12 * 86_400_000);
  await h.sql(
    'UPDATE glyph_messages SET recipient_email=$2,sent_at=$3 WHERE id=$1',
    [oldMessage.id, 'old@zeta.example', oldAt],
  );
  await h.sql(
    'UPDATE glyph_messages SET recipient_email=$2,sent_at=$3 WHERE id=$1',
    [recentMessage.id, 'recent@alpha.example', oldAt],
  );
  await h.sql(
    `INSERT INTO glyph_events(id,message_id,type,source,occurred_at,fingerprint)
     VALUES($1,$2,'reply','matched references',$3,$1)`,
    [fixtureId(), recentMessage.id, new Date(edge.now - 86_400_000)],
  );

  const read = async (query = '') =>
    (await h.request(`/companies${query}`, { user: owner })).json();
  expect(
    (await read('?sort=name')).companies.map((company) => company.domain),
  ).toEqual(['zeta.example', 'beta.example', 'alpha.example']);
  expect(
    (await read('?sort=recent')).companies.map((company) => company.domain),
  ).toEqual(['alpha.example', 'zeta.example', 'beta.example']);
  expect(
    (await read('?sort=days')).companies.map((company) => company.domain),
  ).toEqual(['zeta.example', 'alpha.example', 'beta.example']);
  expect(
    (await read('?search=beta.example')).companies.map(
      (company) => company.domain,
    ),
  ).toEqual(['beta.example']);
  expect(
    (await h.request('/companies?sort=unsupported', { user: owner })).status,
  ).toBe(400);
});

test('profile edits persist per owner and can reset the suggested site and clear socials', async () => {
  const owner = h.identity(),
    other = h.identity();
  await contact(owner, 'a@example.com');
  await contact(other, 'b@example.com');
  expect(
    (
      await h.request('/companies/example.com', {
        user: owner,
        method: 'PATCH',
        body: { ...profile, ownerId: other },
      })
    ).status,
  ).toBe(200);
  const mine = await (
    await h.request('/companies/example.com', { user: owner })
  ).json();
  const theirs = await (
    await h.request('/companies/example.com', { user: other })
  ).json();
  expect(mine.company).toMatchObject({ ...profile, websiteSuggested: false });
  expect(theirs.company).toMatchObject({
    ...profile,
    canEdit: false,
  });
  const reset = await (
    await h.request('/companies/example.com', {
      user: owner,
      method: 'PATCH',
      body: { name: 'Example', website: '', socialLinks: [] },
    })
  ).json();
  expect(reset).toMatchObject({
    name: 'Example',
    websiteSuggested: true,
    socialLinks: [],
  });
  const search = await (
    await h.request('/companies?search=Example', { user: owner })
  ).json();
  expect(search.companies[0].name).toBe('Example');
});

test('company writes use the authenticated transaction owner under concurrent requests', async () => {
  const first = h.identity(),
    second = h.identity();
  await contact(first, 'one@context.invalid');
  await contact(second, 'two@context.invalid');
  await h.sql(`CREATE FUNCTION fixture_company_owner() RETURNS trigger
    LANGUAGE plpgsql AS $$ BEGIN
      IF NEW.owner_id IS DISTINCT FROM nullif(current_setting('glyph.owner_id',true),'') THEN
        RAISE EXCEPTION 'owner context missing' USING ERRCODE='42501';
      END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER fixture_company_owner BEFORE INSERT OR UPDATE ON glyph_companies
    FOR EACH ROW EXECUTE FUNCTION fixture_company_owner()`);
  try {
    await expect(
      h.sql(
        `INSERT INTO glyph_companies(owner_id,domain,name) VALUES($1,'context.invalid','Missing')`,
        [first],
      ),
    ).rejects.toMatchObject({ code: '42501' });
    const replies = await Promise.all(
      [first, second].map((user, index) =>
        h.request('/companies/context.invalid', {
          user,
          method: 'PATCH',
          body: { ...profile, name: `Owner ${index}`, ownerId: first },
        }),
      ),
    );
    expect(replies.map((reply) => reply.status)).toEqual([200, 200]);
    for (const [index, user] of [first, second].entries()) {
      const result = await (
        await h.request('/companies/context.invalid', { user })
      ).json();
      expect(result.company.name).toBe(`Owner ${index}`);
    }
    const context = await h.sql(
      "SELECT nullif(current_setting('glyph.owner_id',true),'') AS owner",
    );
    expect(context.rows[0].owner).toBeNull();
  } finally {
    await h.sql(
      'DROP TRIGGER fixture_company_owner ON glyph_companies; DROP FUNCTION fixture_company_owner()',
    );
  }
});

test('foreign companies are shared read-only and unknown domains remain missing', async () => {
  const owner = h.identity();
  await contact(h.identity(), 'foreign@example.com');
  for (const domain of ['example.com', 'missing.com', 'gmail.com']) {
    expect(
      (await h.request(`/companies/${domain}`, { user: owner })).status,
    ).toBe(domain === 'example.com' ? 200 : 404);
    expect(
      (
        await h.request(`/companies/${domain}`, {
          user: owner,
          method: 'PATCH',
          body: profile,
        })
      ).status,
    ).toBe(404);
  }
  expect(
    (
      await h.sql(
        'SELECT count(*)::int AS count FROM glyph_companies WHERE owner_id=$1',
        [owner],
      )
    ).rows[0].count,
  ).toBe(0);
});

test('last contact uses stored communication, not pixel loads, link requests, drafts or another owner', async () => {
  const owner = h.identity();
  await contact(owner, 'person@example.com');
  const m = await messageFixture(h.sql, {
    ownerId: owner,
    recipientEmail: 'person@example.com',
    status: 'sent',
  });
  const last = new Date(edge.now - 5 * 86_400_000);
  await h.sql(
    'UPDATE glyph_messages SET recipient_email=$2,to_emails=$3,sent_at=$4 WHERE id=$1',
    [m.id, 'person@example.com', ['person@example.com'], last],
  );
  for (const type of ['open', 'click'])
    await h.sql(
      'INSERT INTO glyph_events(id,message_id,type,source,occurred_at,fingerprint) VALUES($1,$2,$3,$4,$5,$1)',
      [fixtureId(), m.id, type, 'unverified', new Date(edge.now)],
    );
  const draft = await messageFixture(h.sql, {
    ownerId: owner,
    status: 'draft',
  });
  await h.sql('UPDATE glyph_messages SET recipient_email=$2 WHERE id=$1', [
    draft.id,
    'person@example.com',
  ]);
  const foreign = await messageFixture(h.sql, {
    ownerId: h.identity(),
    status: 'sent',
  });
  await h.sql(
    'UPDATE glyph_messages SET recipient_email=$2,sent_at=$3 WHERE id=$1',
    [foreign.id, 'person@example.com', new Date(edge.now)],
  );
  const data = await (
    await h.request('/companies/example.com', { user: owner })
  ).json();
  expect(data.company).toMatchObject({
    lastCommunicationAt: last.toISOString(),
    daysSinceLastCommunication: 5,
  });
});

test('recorded replies count as communication without attributing them to a specific POC', async () => {
  const owner = h.identity();
  await contact(owner, 'person@example.com');
  const m = await messageFixture(h.sql, { ownerId: owner, status: 'sent' });
  const last = new Date(edge.now - 86_400_000);
  await h.sql(
    'UPDATE glyph_messages SET recipient_email=$2,sent_at=$3 WHERE id=$1',
    [m.id, 'person@example.com', new Date(edge.now - 5 * 86_400_000)],
  );
  await h.sql(
    'INSERT INTO glyph_events(id,message_id,type,source,occurred_at,fingerprint) VALUES($1,$2,$3,$4,$5,$1)',
    [fixtureId(), m.id, 'reply', 'matched references', last],
  );
  const data = await (
    await h.request('/companies/example.com', { user: owner })
  ).json();
  expect(data.company).toMatchObject({
    lastCommunicationAt: last.toISOString(),
    daysSinceLastCommunication: 1,
  });
});

test('profile validation blocks unsafe links, duplicate platforms and whitespace-only names without changing stored data', async () => {
  const owner = h.identity();
  await contact(owner, 'person@example.com');
  for (const body of [
    { ...profile, name: ' ' },
    { ...profile, website: 'javascript:bad()' },
    {
      ...profile,
      socialLinks: [{ platform: 'linkedin', url: 'https://evil.com/profile' }],
    },
    {
      ...profile,
      socialLinks: [profile.socialLinks[0], profile.socialLinks[0]],
    },
  ])
    expect(
      (
        await h.request('/companies/example.com', {
          user: owner,
          method: 'PATCH',
          body,
        })
      ).status,
    ).toBe(400);
  expect(
    (
      await h.sql(
        'SELECT count(*)::int AS count FROM glyph_companies WHERE owner_id=$1',
        [owner],
      )
    ).rows[0].count,
  ).toBe(0);
});

test('company and POC pagination are stable, complete and owner-scoped with escaped search', async () => {
  const owner = h.identity();
  for (let i = 0; i < 51; i++)
    await contact(owner, `person${String(i).padStart(2, '0')}@example.com`);
  const first = await (
    await h.request('/companies/example.com', { user: owner })
  ).json();
  const second = await (
    await h.request('/companies/example.com?offset=50', { user: owner })
  ).json();
  expect([
    first.contacts.length,
    second.contacts.length,
    second.totalContacts,
  ]).toEqual([50, 1, 51]);
  expect(
    new Set([...first.contacts, ...second.contacts].map((c) => c.id)).size,
  ).toBe(51);
  expect(
    (await h.request('/companies?offset=-1', { user: owner })).status,
  ).toBe(400);
  expect(
    (await (await h.request('/companies?search=%25', { user: owner })).json())
      .total,
  ).toBe(0);
});

test('database rejects malformed company profiles while the composite key allows separate owners', async () => {
  const owner = h.identity();
  const insert =
    'INSERT INTO glyph_companies(owner_id,domain,name,social_links) VALUES($1,$2,$3,$4)';
  await expect(
    h.sql(insert, [owner, 'example.com', ' ', '[]']),
  ).rejects.toThrow();
  await expect(
    h.sql(insert, [owner, 'example.com', 'Example', '{}']),
  ).rejects.toThrow();
  await expect(
    h.sql(insert, [owner, 'EXAMPLE.COM', 'Example', '[]']),
  ).rejects.toThrow();
  await h.sql(insert, [owner, 'example.com', 'Example', '[]']);
  await h.sql(insert, [h.identity(), 'example.com', 'Other', '[]']);
  await expect(
    h.sql(insert, [owner, 'example.com', 'Duplicate', '[]']),
  ).rejects.toThrow();
});

test('company list pages cover all shared grouped domains', async () => {
  const owner = h.identity();
  await h.sql(
    `INSERT INTO glyph_contacts(id,owner_id,first_name,last_name,email,email_suffix)
     SELECT $1 || '-' || n, $1, 'Known', 'Contact', 'person@company' || lpad(n::text,2,'0') || '.com', 'company' || lpad(n::text,2,'0') || '.com'
     FROM generate_series(1,51) n`,
    [owner],
  );
  await contact(h.identity(), 'other@foreign.com');
  const first = await (await h.request('/companies', { user: owner })).json();
  const next = await (
    await h.request('/companies?offset=50', { user: owner })
  ).json();
  expect([first.companies.length, next.companies.length, next.total]).toEqual([
    50, 2, 52,
  ]);
  expect(
    new Set([...first.companies, ...next.companies].map((c) => c.domain)).size,
  ).toBe(52);
});

test('company correspondence includes Cc and Bcc but excludes archived history', async () => {
  const owner = h.identity();
  await contact(owner, 'person@example.com');
  const m = await messageFixture(h.sql, { ownerId: owner });
  const last = new Date(edge.now - 2 * 86_400_000);
  await h.sql(
    'UPDATE glyph_messages SET cc_emails=$2,bcc_emails=$3,sent_at=$4 WHERE id=$1',
    [m.id, ['PERSON@EXAMPLE.COM'], ['person@example.com'], last],
  );
  const archived = await messageFixture(h.sql, { ownerId: owner });
  await h.sql(
    'UPDATE glyph_messages SET recipient_email=$2,sent_at=$3,archived_at=$3 WHERE id=$1',
    [archived.id, 'person@example.com', new Date(edge.now)],
  );
  const data = await (
    await h.request('/companies/example.com', { user: owner })
  ).json();
  expect(data.company).toMatchObject({
    daysSinceLastCommunication: 2,
    lastCommunicationAt: last.toISOString(),
  });
});

test('archiving companies before a cutoff hides older owner domains while preserving contacts and active domains', async () => {
  const owner = h.identity();
  const other = h.identity();
  const oldTime = new Date('2026-12-10T12:00:00Z');
  const recentTime = new Date('2026-12-16T12:00:00Z');
  const cutoff = '2026-12-16T00:00:00Z';

  await contact(owner, 'a@old-only.example');
  await contact(owner, 'b@mixed.example');
  await contact(owner, 'c@mixed.example');
  await contact(owner, 'd@new-only.example');
  await contact(other, 'e@other-old.example');

  await h.sql(
    `UPDATE glyph_contacts SET created_at=$1 WHERE email IN ('a@old-only.example','b@mixed.example','e@other-old.example')`,
    [oldTime],
  );
  await h.sql(
    `UPDATE glyph_contacts SET created_at=$1 WHERE email IN ('c@mixed.example','d@new-only.example')`,
    [recentTime],
  );
  await h.sql(
    `INSERT INTO glyph_companies(owner_id,domain,name,website) VALUES($1,'old-only.example','Old Co','https://old-only.example')`,
    [owner],
  );

  const res = await h.request('/companies/archive-before', {
    user: owner,
    method: 'POST',
    body: { before: cutoff },
  });
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({
    archivedCount: 1,
    before: '2026-12-16T00:00:00.000Z',
  });

  // Old-only is hidden from list & detail and rejects stale edits.
  const list = await (await h.request('/companies', { user: owner })).json();
  expect(list.companies.map((c) => c.domain).sort()).toEqual([
    'mixed.example',
    'new-only.example',
    'other-old.example',
  ]);
  expect(
    (await h.request('/companies/old-only.example', { user: owner })).status,
  ).toBe(404);
  expect(
    (
      await h.request('/companies/old-only.example', {
        user: owner,
        method: 'PATCH',
        body: { name: 'Stale', website: '', socialLinks: [] },
      })
    ).status,
  ).toBe(404);

  // Retained-state: contacts and custom company profile name remain in PostgreSQL.
  expect(
    (
      await h.sql(
        `SELECT count(*)::int AS count FROM glyph_contacts WHERE owner_id=$1`,
        [owner],
      )
    ).rows[0].count,
  ).toBe(4);
  const stored = (
    await h.sql(
      `SELECT name, archived_at IS NOT NULL AS archived FROM glyph_companies WHERE owner_id=$1 AND domain='old-only.example'`,
      [owner],
    )
  ).rows[0];
  expect(stored).toEqual({ name: 'Old Co', archived: true });

  // Single-company archive is owner-scoped and idempotent-safe (404 when already archived or foreign).
  expect(
    (
      await h.request('/companies/other-old.example/archive', {
        user: owner,
        method: 'POST',
      })
    ).status,
  ).toBe(404);
  const single = await h.request('/companies/new-only.example/archive', {
    user: owner,
    method: 'POST',
  });
  expect(single.status).toBe(200);
  expect((await single.json()).domain).toBe('new-only.example');
  expect(
    (
      await h.request('/companies/new-only.example/archive', {
        user: owner,
        method: 'POST',
      })
    ).status,
  ).toBe(404);
});
