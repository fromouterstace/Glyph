import { beforeAll, afterAll, expect, test } from 'vitest';
import { serviceHarness } from './helpers/service-harness.mjs';
import { fixtureId, messageFixture } from '../lib/database-fixture.mjs';
import { createHash } from 'node:crypto';

let h;
beforeAll(async () => {
  h = await serviceHarness();
});
afterAll(async () => {
  await h?.close();
});
async function contact(owner, email = `${fixtureId()}@example.invalid`) {
  const id = fixtureId();
  await h.sql(
    'INSERT INTO glyph_contacts(id,owner_id,first_name,last_name,email,email_suffix) VALUES($1,$2,$3,$4,$5,$6)',
    [id, owner, 'CRM', 'Fixture', email, email.split('@')[1]],
  );
  return { id, email };
}
async function list(owner, section = 'leads', query = '') {
  const response = await h.request(`/crm?section=${section}${query}`, {
    user: owner,
  });
  expect(response.status).toBe(200);
  return response.json();
}
function save(owner, id, stage, closedOutcome = null, notes = '') {
  return h.request(`/crm/${id}`, {
    user: owner,
    method: 'PATCH',
    body: { stage, closedOutcome, notes },
  });
}
async function event(message, type) {
  await h.sql(
    'INSERT INTO glyph_events(id,message_id,type,source,fingerprint) VALUES($1,$2,$3,$4,$5)',
    [fixtureId(), message.id, type, 'fixture', fixtureId()],
  );
}

test('CRM routes reject missing sessions, foreign owners and cross-origin writes', async () => {
  const owner = h.identity(),
    other = h.identity();
  const c = await contact(owner);
  expect((await h.request('/crm?section=leads')).status).toBe(401);
  expect(
    (await h.request('/crm?section=leads', { user: owner, session: '' }))
      .status,
  ).toBe(401);
  expect((await save(other, c.id, 'Sales Lead')).status).toBe(404);
  expect((await list(other)).items).toEqual([]);
  const denied = await h.request(`/crm/${c.id}`, {
    user: owner,
    method: 'PATCH',
    headers: { origin: 'https://attacker.invalid' },
    body: { stage: 'Sales Lead', closedOutcome: null, notes: '' },
  });
  expect(denied.status).toBe(403);
  expect((await list(owner)).items[0].stage).toBeNull();
});

test('sent, open, click and reply evidence qualify automatically with stable precedence', async () => {
  const owner = h.identity(),
    c = await contact(owner);
  const m = await messageFixture(h.sql, { ownerId: owner, status: 'sent' });
  await h.sql('UPDATE glyph_messages SET recipient_email=$2 WHERE id=$1', [
    m.id,
    c.email,
  ]);
  expect((await list(owner)).items[0].stage).toBe('GTM Lead');
  await event(m, 'open');
  expect((await list(owner)).items[0].stage).toBe('GTM Qualified Lead');
  await event(m, 'reply');
  await event(m, 'click');
  const row = (await list(owner)).items[0];
  expect(row.stage).toBe('Sales Lead');
  expect(row).toMatchObject({
    sent: 1,
    opens: 1,
    clicks: 1,
    replies: 1,
    manual: false,
  });
});

test('shared-message reply events cannot assign a replying POC', async () => {
  const owner = h.identity(),
    c = await contact(owner);
  const m = await messageFixture(h.sql, { ownerId: owner, status: 'sent' });
  await h.sql(
    'UPDATE glyph_messages SET recipient_email=$2,to_emails=$3 WHERE id=$1',
    [m.id, c.email, [c.email, 'other@example.invalid']],
  );
  await event(m, 'reply');
  expect((await list(owner)).items[0]).toMatchObject({
    stage: 'GTM Lead',
    replies: 0,
  });
});

test('manual stages survive activity and persist notes; automatic reset reuses evidence', async () => {
  const owner = h.identity(),
    c = await contact(owner);
  expect(
    (
      await save(
        owner,
        c.id,
        'Sales Opportunity Nurture',
        null,
        'Revisit next quarter',
      )
    ).status,
  ).toBe(200);
  expect((await list(owner)).items).toEqual([]);
  expect((await list(owner, 'opportunities')).items[0]).toMatchObject({
    stage: 'Sales Opportunity Nurture',
    manual: true,
    notes: 'Revisit next quarter',
  });
  const m = await messageFixture(h.sql, { ownerId: owner, status: 'sent' });
  await h.sql('UPDATE glyph_messages SET recipient_email=$2 WHERE id=$1', [
    m.id,
    c.email,
  ]);
  expect((await list(owner, 'opportunities')).items[0].stage).toBe(
    'Sales Opportunity Nurture',
  );
  expect(
    (await save(owner, c.id, null, null, 'Revisit next quarter')).status,
  ).toBe(200);
  expect((await list(owner)).items[0]).toMatchObject({
    stage: 'GTM Lead',
    manual: false,
    notes: 'Revisit next quarter',
  });
});

test('all user stage terms round-trip and Closed Opportunity requires Lost or Won', async () => {
  const owner = h.identity(),
    c = await contact(owner);
  for (const stage of [
    'GTM Lead',
    'GTM Qualified Lead',
    'Sales Lead',
    'Sales Qualified Lead',
    'Sales Opportunity',
    'Sales Qualified Opportunity',
    'Sales Opportunity Nurture',
    'Sales Opportunity Ghost',
    'GTM Nurture',
    'Marketing Qualified Lead',
    'Marketing Qualified Opportunity',
    'Marketing Lead',
    'Marketing Opportunity',
  ]) {
    expect((await save(owner, c.id, stage)).status).toBe(200);
  }
  for (const outcome of ['Lost', 'Won']) {
    expect(
      (await save(owner, c.id, 'Closed Opportunity', outcome)).status,
    ).toBe(200);
    expect((await list(owner, 'opportunities')).items[0].closedOutcome).toBe(
      outcome,
    );
  }
  expect((await save(owner, c.id, 'Closed Opportunity')).status).toBe(400);
  expect((await save(owner, c.id, 'Sales Lead', 'Won')).status).toBe(400);
  expect((await save(owner, c.id, null, 'Won')).status).toBe(400);
  expect((await save(owner, c.id, 'Fake Stage')).status).toBe(400);
  expect((await save(owner, c.id, null, null, 'x'.repeat(10001))).status).toBe(
    400,
  );
});

test('only owner-matched booked offers promote SQL, never elapsed or unbooked slots', async () => {
  const owner = h.identity(),
    c = await contact(owner),
    other = await contact(h.identity());
  const start = '2030-11-20T17:00:00.000Z',
    end = '2030-11-20T17:30:00.000Z';
  const hash = createHash('sha256').update(c.email).digest('hex');
  await h.sql(
    `INSERT INTO glyph_calendar_booking_offers(id,owner_id,token_hash,timezone,duration_minutes,offered_slots,state,expires_at,booked_start,booked_end,guest_email_hash,google_event_id,booked_at)
    VALUES($1,$2,$3,'America/Los_Angeles',30,$4::jsonb,'booked','2030-11-21',$5,$6,$7,$8,now())`,
    [
      fixtureId(),
      owner,
      fixtureId(),
      JSON.stringify([{ start, end }]),
      start,
      end,
      hash,
      'fixture-event',
    ],
  );
  expect((await list(owner)).items[0]).toMatchObject({
    stage: 'Sales Qualified Lead',
    booked: 1,
  });
  expect((await list(owner, 'opportunities')).items).toEqual([]);
  expect(
    (
      await list(
        (
          await h.sql('SELECT owner_id FROM glyph_contacts WHERE id=$1', [
            other.id,
          ])
        ).rows[0].owner_id,
      )
    ).items[0].booked,
  ).toBe(0);
});

test('database rejects invalid outcomes, overlong notes, and cross-owner contact references', async () => {
  const owner = h.identity(),
    c = await contact(owner);
  for (const [stage, outcome] of [
    [null, 'Won'],
    ['Closed Opportunity', null],
    ['Sales Lead', 'Lost'],
    ['Invalid', null],
  ]) {
    await expect(
      h.sql(
        'INSERT INTO glyph_crm_records(owner_id,contact_email,stage,closed_outcome) VALUES($1,$2,$3,$4)',
        [owner, c.email, stage, outcome],
      ),
    ).rejects.toThrow();
  }
  await expect(
    h.sql(
      'INSERT INTO glyph_crm_records(owner_id,contact_email) VALUES($1,$2)',
      [h.identity(), c.email],
    ),
  ).rejects.toThrow();
  await expect(
    h.sql(
      'INSERT INTO glyph_crm_records(owner_id,contact_email,notes) VALUES($1,$2,$3)',
      [owner, c.email, 'x'.repeat(10001)],
    ),
  ).rejects.toThrow();
});

test('draft and inbound correspondence never become emailed-POC evidence', async () => {
  const owner = h.identity(),
    c = await contact(owner);
  const draft = await messageFixture(h.sql, {
    ownerId: owner,
    status: 'draft',
  });
  const inbound = await messageFixture(h.sql, {
    ownerId: owner,
    status: 'sent',
  });
  await h.sql(
    'UPDATE glyph_messages SET recipient_email=$2 WHERE id=ANY($1::text[])',
    [[draft.id, inbound.id], c.email],
  );
  await h.sql(
    'INSERT INTO glyph_message_threads(message_id,conversation_id,sender_email) VALUES($1,$2,$3)',
    [inbound.id, fixtureId(), c.email],
  );
  expect((await list(owner)).items[0]).toMatchObject({ sent: 0, stage: null });
});

test('the same email under different owners has independent manual decisions', async () => {
  const first = h.identity(),
    second = h.identity();
  const a = await contact(first),
    b = await contact(second, a.email);
  await save(first, a.id, 'Sales Opportunity', null, 'Private opportunity');
  await save(second, b.id, 'Marketing Lead', null, 'Different record');
  expect((await list(first, 'opportunities')).items[0]).toMatchObject({
    notes: 'Private opportunity',
    stage: 'Sales Opportunity',
  });
  expect((await list(second)).items[0]).toMatchObject({
    notes: 'Different record',
    stage: 'Marketing Lead',
  });
  expect((await list(second, 'opportunities')).total).toBe(0);
  const spoofed = await h.request(`/crm/${b.id}`, {
    user: second,
    method: 'PATCH',
    body: {
      ownerId: first,
      stage: 'Sales Lead',
      closedOutcome: null,
      notes: '',
    },
  });
  expect(spoofed.status).toBe(400);
});

test('unbooked offers and unrelated email hashes never qualify a contact', async () => {
  const owner = h.identity(),
    c = await contact(owner);
  await h.sql(
    `INSERT INTO glyph_calendar_booking_offers(id,owner_id,token_hash,timezone,duration_minutes,offered_slots,state,expires_at)
    VALUES($1,$2,$3,'America/Los_Angeles',30,$4::jsonb,'open','2030-11-21')`,
    [
      fixtureId(),
      owner,
      fixtureId(),
      JSON.stringify([
        { start: '2030-11-20T17:00:00.000Z', end: '2030-11-20T17:30:00.000Z' },
      ]),
    ],
  );
  expect((await list(owner)).items[0]).toMatchObject({
    contactId: c.id,
    stage: null,
    booked: 0,
  });
});

test('the second page preserves total and ordering after filtering', async () => {
  const owner = h.identity();
  await h.sql(
    `INSERT INTO glyph_contacts(id,owner_id,first_name,last_name,email,email_suffix)
    SELECT $1 || n,$1,'Page',lpad(n::text,3,'0'),'page' || n || '@example.invalid','example.invalid'
    FROM generate_series(1,55) n`,
    [owner],
  );
  const first = await list(owner);
  const second = await list(owner, 'leads', '&offset=50&search=page');
  expect(first.items).toHaveLength(50);
  expect(second.total).toBe(55);
  expect(second.items).toHaveLength(5);
  expect(second.items[0].name).toBe('Page 051');
});

test('search and stage filters apply before pagination without leaking another owner', async () => {
  const owner = h.identity(),
    c = await contact(owner, 'crm-search@example.invalid');
  await contact(h.identity(), 'private-search@example.invalid');
  await save(owner, c.id, 'Marketing Lead');
  expect(
    (await list(owner, 'leads', '&search=CRM-SEARCH&stage=Marketing%20Lead'))
      .total,
  ).toBe(1);
  expect((await list(owner, 'leads', '&search=private-search')).total).toBe(0);
  expect((await list(owner, 'leads', '&offset=50')).items).toEqual([]);
  expect(
    (await h.request('/crm?section=unknown', { user: owner })).status,
  ).toBe(400);
  expect(
    (await h.request('/crm?section=leads&offset=-1', { user: owner })).status,
  ).toBe(400);
});
