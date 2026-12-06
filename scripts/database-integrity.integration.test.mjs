import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import {
  databaseCheckContracts,
  databaseIndexContracts,
  databasePrimaryKeyContracts,
  databaseReferenceContracts,
} from '../artifacts/api-server/src/lib/database-integrity-contract.ts';
import {
  fixtureId,
  isolatedDatabase,
  messageFixture,
} from './lib/database-fixture.mjs';

let database;
let client;
let message;
let bookingOfferId;
let integrityEventId;
let integrityAttachmentIds;
let probeNumber = 0;
let transactionOpen = false;

before(async () => {
  database = await isolatedDatabase();
  client = await database.connect();
  await client.query('BEGIN');
  transactionOpen = true;
  message = await messageFixture(client.query.bind(client));
  integrityEventId = fixtureId();
  await client.query(
    `INSERT INTO glyph_events(id,message_id,type,source,fingerprint)
     VALUES ($1,$2,'open','integrity-fixture',$1)`,
    [integrityEventId, message.id],
  );
  integrityAttachmentIds = [fixtureId(), fixtureId(), fixtureId()];
  for (const [index, ownerId] of [
    [0, message.ownerId],
    [1, message.ownerId],
    [2, 'other-integrity-owner'],
  ]) {
    await client.query(
      `INSERT INTO glyph_attachments
        (id,owner_id,name,size,content_type,object_path,generation)
       VALUES ($1,$2,'fixture.txt',3,'text/plain',$3,'fixture-generation')`,
      [integrityAttachmentIds[index], ownerId, `/fixture/${index}`],
    );
  }
  bookingOfferId = fixtureId();
  await client.query(
    `INSERT INTO glyph_calendar_booking_offers
       (id,owner_id,token_hash,timezone,duration_minutes,offered_slots,expires_at)
     VALUES ($1,'integrity-owner',$2,'UTC',30,$3::jsonb,$4)`,
    [
      bookingOfferId,
      fixtureId(),
      JSON.stringify([
        { start: '2026-01-05T17:00:00.000Z', end: '2026-01-05T17:30:00.000Z' },
      ]),
      new Date(Date.now() + 86_400_000),
    ],
  );
});

after(async () => {
  if (transactionOpen) await client.query('ROLLBACK');
  client?.release();
  await database?.close();
});

test('library category CHECK permits both categories and legacy nulls but rejects unsupported values', async () => {
  const columns = [
    'id',
    'owner_id',
    'name',
    'size',
    'content_type',
    'object_path',
    'library_category',
  ];
  for (const category of [null, 'foundational', 'sales']) {
    const base = [
      fixtureId(),
      'library-fixture',
      'guide.pdf',
      3,
      'application/pdf',
      '/fixture/library',
    ];
    await verifyCase(
      'glyph_attachments_library_category_check',
      columns,
      [...base, category],
      [...base, 'unsupported'],
    );
  }
});

test('library cohort CHECK permits supported cohorts and null while rejecting unknown values', async () => {
  const columns = [
    'id',
    'owner_id',
    'name',
    'size',
    'content_type',
    'object_path',
    'library_category',
    'library_cohort',
  ];
  for (const cohort of [
    'inbound_copy',
    'outbound_copy',
    'sequitor_copy',
    'other',
    null,
  ]) {
    const base = [
      fixtureId(),
      'library-fixture',
      'cohort.pdf',
      3,
      'application/pdf',
      '/fixture/cohort',
      'sales',
    ];
    await verifyCase(
      'glyph_attachments_library_cohort_check',
      columns,
      [...base, cohort],
      [...base, 'unsupported'],
    );
  }
});

function rowCase(table, columns, values) {
  const identifiers = [table, ...columns];
  assert.ok(identifiers.every((name) => /^[a-z_]+$/.test(name)));
  const placeholders = values.map((_, index) => `$${index + 1}`).join(',');
  return {
    text: `INSERT INTO ${table} (${columns.join(',')}) VALUES (${placeholders})`,
    values,
  };
}

async function verifyCase(contractName, columns, valid, invalid) {
  const contract = databaseCheckContracts.find(
    (item) => item.name === contractName,
  );
  assert.ok(contract, `missing contract ${contractName}`);
  for (const [shouldPass, values] of [
    [true, valid],
    [false, invalid],
  ]) {
    const savepoint = `integrity_probe_${++probeNumber}`;
    await client.query(`SAVEPOINT ${savepoint}`);
    const statement = rowCase(contract.table, columns, values);
    try {
      if (shouldPass) {
        await client.query(statement.text, statement.values);
      } else {
        await assert.rejects(
          client.query(statement.text, statement.values),
          (error) =>
            error.code === '23514' && error.constraint === contractName,
        );
      }
    } finally {
      await client.query(`ROLLBACK TO SAVEPOINT ${savepoint}`);
      await client.query(`RELEASE SAVEPOINT ${savepoint}`);
    }
  }
}

async function assertRejectedInSavepoint(name, operation, predicate) {
  assert.match(name, /^[a-z_]+$/);
  await client.query(`SAVEPOINT ${name}`);
  try {
    await assert.rejects(operation(), predicate);
  } finally {
    await client.query(`ROLLBACK TO SAVEPOINT ${name}`);
    await client.query(`RELEASE SAVEPOINT ${name}`);
  }
}

const availability = (days, start, end, slot) => [
  `availability-${fixtureId()}`,
  'UTC',
  days,
  start,
  end,
  slot,
];
const availabilityColumns = [
  'owner_id',
  'timezone',
  'days',
  'start_time',
  'end_time',
  'slot_minutes',
];

test('availability check contracts accept valid hours and reject invalid weekdays, hours and slots', async () => {
  await verifyCase(
    'glyph_calendar_days_check',
    availabilityColumns,
    availability([1, 2, 3], '09:00', '17:00', 30),
    availability([0], '09:00', '17:00', 30),
  );
  await verifyCase(
    'glyph_calendar_hours_check',
    availabilityColumns,
    availability([1], '09:00', '17:00', 30),
    availability([1], '17:00', '09:00', 30),
  );
  await verifyCase(
    'glyph_calendar_slot_check',
    availabilityColumns,
    availability([1], '09:00', '17:00', 30),
    availability([1], '09:00', '17:00', 10),
  );
  await verifyCase(
    'glyph_calendar_days_unique_check',
    availabilityColumns,
    availability([1, 2, 3], '09:00', '17:00', 30),
    availability([1, 1, 2], '09:00', '17:00', 30),
  );
});

const offerColumns = [
  'id',
  'owner_id',
  'token_hash',
  'timezone',
  'duration_minutes',
  'offered_slots',
  'state',
  'expires_at',
  'booked_start',
  'booked_end',
  'guest_email_hash',
  'google_event_id',
  'booked_at',
];
const offer = (patch = {}) => ({
  id: fixtureId(),
  owner: 'integrity-owner',
  token: fixtureId(),
  timezone: 'UTC',
  duration: 30,
  slots: JSON.stringify([
    { start: '2026-01-05T17:00:00.000Z', end: '2026-01-05T17:30:00.000Z' },
  ]),
  state: 'open',
  expires: new Date(Date.now() + 86_400_000),
  bookedStart: null,
  bookedEnd: null,
  guestHash: null,
  googleEventId: null,
  bookedAt: null,
  ...patch,
});
const offerValues = (row) => [
  row.id,
  row.owner,
  row.token,
  row.timezone,
  row.duration,
  row.slots,
  row.state,
  row.expires,
  row.bookedStart,
  row.bookedEnd,
  row.guestHash,
  row.googleEventId,
  row.bookedAt,
];

test('booking check contracts accept complete valid offers and reject invalid offers', async () => {
  await verifyCase(
    'glyph_calendar_booking_duration_check',
    offerColumns,
    offerValues(offer()),
    offerValues(offer({ duration: 17 })),
  );
  await verifyCase(
    'glyph_calendar_booking_state_check',
    offerColumns,
    offerValues(offer()),
    offerValues(offer({ state: 'unknown' })),
  );
  await verifyCase(
    'glyph_calendar_booking_result_check',
    offerColumns,
    offerValues(offer()),
    offerValues(offer({ state: 'booked' })),
  );
  await verifyCase(
    'glyph_calendar_booking_slots_check',
    offerColumns,
    offerValues(offer()),
    offerValues(offer({ slots: '[]' })),
  );
});

test('booking slots enforce interval duration and selected-result consistency', async () => {
  const slot = {
    start: '2026-01-05T17:00:00.000Z',
    end: '2026-01-05T17:30:00.000Z',
  };
  const bookedAt = new Date();
  const bookedOffer = (patch = {}) =>
    offer({
      state: 'booked',
      bookedStart: new Date(slot.start),
      bookedEnd: new Date(slot.end),
      guestHash: 'guest-hash',
      googleEventId: 'google-event',
      bookedAt,
      ...patch,
    });
  await verifyCase(
    'glyph_calendar_booking_slots_semantics_check',
    offerColumns,
    offerValues(offer()),
    offerValues(offer({ slots: JSON.stringify([{ end: slot.end }]) })),
  );
  await verifyCase(
    'glyph_calendar_booking_slots_semantics_check',
    offerColumns,
    offerValues(offer()),
    offerValues(
      offer({
        slots: JSON.stringify([{ ...slot, end: '2026-01-05T17:45:00.000Z' }]),
      }),
    ),
  );
  await verifyCase(
    'glyph_calendar_booking_slots_semantics_check',
    offerColumns,
    offerValues(offer()),
    offerValues(
      offer({ slots: JSON.stringify([{ ...slot, end: slot.start }]) }),
    ),
  );
  await verifyCase(
    'glyph_calendar_booking_slots_semantics_check',
    offerColumns,
    offerValues(
      bookedOffer({
        slots: JSON.stringify([
          slot,
          {
            start: '2026-01-05T18:00:00.000Z',
            end: '2026-01-05T18:30:00.000Z',
          },
        ]),
        bookedStart: new Date('2026-01-05T18:00:00.000Z'),
        bookedEnd: new Date('2026-01-05T18:30:00.000Z'),
      }),
    ),
    offerValues(
      bookedOffer({
        bookedStart: new Date('2026-01-05T18:00:00.000Z'),
        bookedEnd: new Date('2026-01-05T18:30:00.000Z'),
      }),
    ),
  );
  await verifyCase(
    'glyph_calendar_booking_slots_semantics_check',
    offerColumns,
    offerValues(bookedOffer()),
    offerValues(
      bookedOffer({
        slots: JSON.stringify([
          slot,
          {
            start: '2026-01-05T18:00:00.000Z',
            end: '2026-01-05T18:30:00.000Z',
          },
        ]),
        bookedStart: new Date(slot.start),
        bookedEnd: new Date('2026-01-05T18:30:00.000Z'),
      }),
    ),
  );
});

const messageStateColumns = [
  'id',
  'owner_id',
  'recipient_email',
  'recipient_name',
  'subject',
  'body',
  'pixel_token',
  'rfc_message_id',
  'status',
  'sent_at',
];
const messageState = (status, sentAt = null) => [
  fixtureId(),
  'integrity-owner',
  'recipient@example.invalid',
  'Recipient',
  'State fixture',
  'State fixture',
  fixtureId(),
  `<${fixtureId()}@integrity.invalid>`,
  status,
  sentAt,
];
const deliveryStateColumns = [
  'id',
  'owner_id',
  'message_id',
  'event_id',
  'type',
  'consent_at',
  'mailbox',
  'status',
  'rfc_message_id',
  'gmail_id',
];
const deliveryState = (status, type, gmailId = null) => [
  fixtureId(),
  message.ownerId,
  message.id,
  integrityEventId,
  type,
  new Date(),
  'integrity@example.invalid',
  status,
  `<${fixtureId()}@integrity.invalid>`,
  gmailId,
];

test('message status checks accept supported states and reject unknown states', async () => {
  for (const status of ['draft', 'sending', 'uncertain', 'sent', 'failed'])
    await verifyCase(
      'glyph_messages_status_check',
      messageStateColumns,
      messageState(status, status === 'sent' ? new Date() : null),
      messageState('unknown'),
    );
});

test('sent messages require sent_at while other states may remain unsent', async () => {
  await verifyCase(
    'glyph_messages_sent_at_check',
    messageStateColumns,
    messageState('sent', new Date()),
    messageState('sent'),
  );
});

test('delivery status checks accept supported states and reject unknown states', async () => {
  for (const status of [
    'pending',
    'sending',
    'sent',
    'uncertain',
    'suppressed',
  ])
    await verifyCase(
      'glyph_deliveries_status_check',
      deliveryStateColumns,
      deliveryState(
        status,
        `state-${status}`,
        status === 'sent' ? 'gmail-id' : null,
      ),
      deliveryState('unknown', `state-invalid-${status}`),
    );
});

test('sent deliveries require their Gmail confirmation ID', async () => {
  await verifyCase(
    'glyph_deliveries_sent_gmail_id_check',
    deliveryStateColumns,
    deliveryState('sent', 'sent-with-id', 'gmail-confirmed'),
    deliveryState('sent', 'sent-without-id'),
  );
});

test('calendar-click settings and delivery rows require bounded consent and results', async () => {
  await verifyCase(
    'glyph_salesforce_calendar_click_settings_consent_check',
    ['owner_id', 'enabled', 'url'],
    ['calendar-settings-valid', false, ''],
    ['calendar-settings-invalid', true, ''],
  );
  const columns = [
    'message_id',
    'event_id',
    'owner_id',
    'consent_id',
    'email_consent_at',
    'organization_id',
    'user_id',
    'status',
    'attempts',
    'lead_id',
  ];
  const row = (status, attempts = 0, leadId = null) => [
    message.id,
    integrityEventId,
    message.ownerId,
    'calendar-consent',
    new Date(),
    'calendar-org',
    'calendar-user',
    status,
    attempts,
    leadId,
  ];
  await verifyCase(
    'glyph_salesforce_calendar_click_deliveries_status_check',
    columns,
    row('pending'),
    row('invalid'),
  );
  await verifyCase(
    'glyph_salesforce_calendar_click_deliveries_attempts_check',
    columns,
    row('pending', 0),
    row('pending', 9),
  );
  await verifyCase(
    'glyph_salesforce_calendar_click_deliveries_claim_check',
    columns,
    row('pending', 0),
    row('sending', 0),
  );
  await verifyCase(
    'glyph_salesforce_calendar_click_deliveries_sent_lead_check',
    columns,
    row('sent', 1, '00Q000000000001AAA'),
    row('sent', 1),
  );
});

const confirmation = (status, payload, gmailId = null) => [
  bookingOfferId,
  status,
  payload,
  gmailId,
];
const confirmationColumns = [
  'offer_id',
  'status',
  'encrypted_payload',
  'gmail_id',
];

test('confirmation check contracts accept valid delivery state and reject incomplete state', async () => {
  await verifyCase(
    'glyph_calendar_confirmations_status_check',
    confirmationColumns,
    confirmation('pending', 'encrypted'),
    confirmation('unknown', 'encrypted'),
  );
  await verifyCase(
    'glyph_calendar_confirmations_sent_check',
    confirmationColumns,
    confirmation('sent', '', 'gmail-confirmation'),
    confirmation('sent', ''),
  );
  await verifyCase(
    'glyph_calendar_confirmations_payload_check',
    confirmationColumns,
    confirmation('pending', 'encrypted'),
    confirmation('pending', ''),
  );
});

const company = (domain, name, profiles) => [
  'integrity-owner',
  domain,
  name,
  '',
  JSON.stringify(profiles),
];
const companyColumns = [
  'owner_id',
  'domain',
  'name',
  'website',
  'social_links',
];
const budget = (kind, windowCount, dayCount) => [
  message.id,
  kind,
  1,
  windowCount,
  1,
  dayCount,
];
const budgetColumns = [
  'message_id',
  'kind',
  'window_bucket',
  'window_count',
  'day_bucket',
  'day_count',
];

test('company and tracking-budget check contracts reject invalid values', async () => {
  await verifyCase(
    'glyph_companies_name_check',
    companyColumns,
    company('integrity.example', 'Integrity', []),
    company('invalid-name.example', '   ', []),
  );
  await verifyCase(
    'glyph_companies_domain_check',
    companyColumns,
    company('integrity.example', 'Integrity', []),
    company('UPPER.example', 'Integrity', []),
  );
  await verifyCase(
    'glyph_companies_social_links_check',
    companyColumns,
    company('integrity.example', 'Integrity', []),
    company('too-many.example', 'Integrity', [1, 2, 3, 4, 5, 6]),
  );
  await verifyCase(
    'glyph_message_attachments_position_check',
    ['owner_id', 'message_id', 'attachment_id', 'position'],
    [message.ownerId, message.id, integrityAttachmentIds[0], 0],
    [message.ownerId, message.id, integrityAttachmentIds[1], -1],
  );

  await verifyCase(
    'glyph_tracking_budgets_kind_check',
    budgetColumns,
    budget('open', 1, 1),
    budget('unknown', 1, 1),
  );
  await verifyCase(
    'glyph_tracking_budgets_counts_check',
    budgetColumns,
    budget('open', 1, 1),
    budget('open', 0, 1),
  );
});

test('company social-link database check enforces supported HTTPS platform URLs', async () => {
  const validProfiles = [
    {
      platform: 'linkedin',
      url: 'https://www.linkedin.com/company/magfast/posts/?feedView=all',
    },
    { platform: 'x', url: 'https://x.com/example' },
    { platform: 'facebook', url: 'https://www.facebook.com/example' },
    { platform: 'instagram', url: 'https://www.instagram.com/example' },
    { platform: 'youtube', url: 'https://youtube.com/@example' },
  ];
  const invalidProfiles = [
    [{ platform: 'mastodon', url: 'https://social.example/@company' }],
    [{ platform: 'linkedin', url: 'https://evil.example/company/example' }],
    [{ platform: 'linkedin', url: 'http://linkedin.com/company/example' }],
    [
      {
        platform: 'linkedin',
        url: 'https://user@linkedin.com/company/example',
      },
    ],
    [
      {
        platform: 'linkedin',
        url: 'https://linkedin.com:8443/company/example',
      },
    ],
    [{ platform: 'linkedin', url: 'https://linkedin.com/?query=profile' }],
    [{ platform: 'linkedin' }],
    [{ platform: 'linkedin', url: 42 }],
    [null],
  ];
  for (const invalid of invalidProfiles) {
    await verifyCase(
      'glyph_companies_social_links_semantics_check',
      companyColumns,
      company('integrity.example', 'Integrity', validProfiles),
      company('invalid-social.example', 'Invalid', invalid),
    );
  }
});

test('contact email and suffix checks enforce canonical identity and matching domains', async () => {
  const columns = [
    'id',
    'owner_id',
    'first_name',
    'last_name',
    'email',
    'email_suffix',
  ];
  const row = (email, suffix) => [
    fixtureId(),
    'integrity-owner',
    'Contact',
    'Fixture',
    email,
    suffix,
  ];
  await verifyCase(
    'glyph_contacts_email_canonical_check',
    columns,
    row('person@example.invalid', 'example.invalid'),
    row('Person@example.invalid', 'example.invalid'),
  );
  await verifyCase(
    'glyph_contacts_email_suffix_check',
    columns,
    row('person@example.invalid', 'example.invalid'),
    row('person@example.invalid', 'wrong.invalid'),
  );
});

test('contact uniqueness is owner-scoped and normalized emails cannot vary by case', async () => {
  const insert = (id, owner, email, suffix) =>
    client.query(
      `INSERT INTO glyph_contacts
        (id,owner_id,first_name,last_name,email,email_suffix)
       VALUES ($1,$2,'Contact','Fixture',$3,$4)`,
      [id, owner, email, suffix],
    );
  const email = 'same@example.invalid';
  const suffix = 'example.invalid';
  await insert(fixtureId(), 'contact-owner-a', email, suffix);
  await assertRejectedInSavepoint(
    'contact_duplicate',
    () => insert(fixtureId(), 'contact-owner-a', email, suffix),
    (error) =>
      error.code === '23505' &&
      error.constraint === 'glyph_contacts_owner_email_idx',
  );
  await assertRejectedInSavepoint(
    'contact_case_variant',
    () =>
      insert(fixtureId(), 'contact-owner-a', 'Same@example.invalid', suffix),
    (error) =>
      error.code === '23514' &&
      error.constraint === 'glyph_contacts_email_canonical_check',
  );
  await insert(fixtureId(), 'contact-owner-b', email, suffix);
});

test('delivery preflights detect rows that the legacy independent references still permit', async () => {
  await client.query('SAVEPOINT delivery_preflight');
  try {
    const other = await messageFixture(client.query.bind(client), {
      ownerId: 'preflight-other',
    });
    const eventId = fixtureId();
    await client.query(
      `INSERT INTO glyph_events(id,message_id,type,source,fingerprint)
       VALUES ($1,$2,'open','integrity-fixture',$1)`,
      [eventId, other.id],
    );
    await client.query(
      `INSERT INTO glyph_deliveries
         (id,owner_id,message_id,event_id,type,consent_at,mailbox,rfc_message_id)
       VALUES ($1,'preflight-other',$2,$3,'open',now(),'fixture@example.invalid',$1)`,
      [fixtureId(), message.id, eventId],
    );
    for (const contract of databaseReferenceContracts.filter(
      (entry) =>
        entry.table === 'glyph_deliveries' &&
        entry.rolloutStatus === 'awaiting-support-key-publication',
    )) {
      const { rows } = await client.query(contract.preflightSql);
      assert.equal(Number(rows[0].violations), 1, contract.name);
    }
  } finally {
    await client.query('ROLLBACK TO SAVEPOINT delivery_preflight');
    await client.query('RELEASE SAVEPOINT delivery_preflight');
  }
});

test('rehearsal: attachment owner FKs enforce owner pairs after support keys exist', async () => {
  for (const contract of databaseReferenceContracts.filter(
    (entry) => entry.table === 'glyph_message_attachments',
  )) {
    assert.equal(contract.rolloutStatus, 'awaiting-support-key-publication');
    await client.query(`ALTER TABLE glyph_message_attachments
      ADD CONSTRAINT "${contract.name}"
      FOREIGN KEY (${contract.columns.join(',')})
      REFERENCES "${contract.referencedTable}" (${contract.referencedColumns.join(',')})`);
  }
  const [firstAttachment, secondAttachment, otherOwnerAttachment] =
    integrityAttachmentIds;
  const insertLink = (ownerId, messageId, attachmentId, position) =>
    client.query(
      `INSERT INTO glyph_message_attachments
        (owner_id,message_id,attachment_id,position)
       VALUES ($1,$2,$3,$4)`,
      [ownerId, messageId, attachmentId, position],
    );
  await insertLink(message.ownerId, message.id, firstAttachment, 0);

  for (const [name, ownerId, messageId, attachmentId] of [
    [
      'glyph_message_attachments_owner_message_fk',
      'other-integrity-owner',
      message.id,
      secondAttachment,
    ],
    [
      'glyph_message_attachments_owner_attachment_fk',
      message.ownerId,
      message.id,
      otherOwnerAttachment,
    ],
  ]) {
    const savepoint = `attachment_reference_${++probeNumber}`;
    await client.query(`SAVEPOINT ${savepoint}`);
    try {
      await assert.rejects(
        insertLink(ownerId, messageId, attachmentId, 1),
        (error) => {
          assert.equal(error.code, '23503');
          assert.equal(error.constraint, name);
          return true;
        },
      );
    } finally {
      await client.query(`ROLLBACK TO SAVEPOINT ${savepoint}`);
      await client.query(`RELEASE SAVEPOINT ${savepoint}`);
    }
  }

  const duplicatePosition = `attachment_position_${++probeNumber}`;
  await client.query(`SAVEPOINT ${duplicatePosition}`);
  try {
    await assert.rejects(
      insertLink(message.ownerId, message.id, secondAttachment, 0),
      (error) => {
        assert.equal(error.code, '23505');
        assert.equal(
          error.constraint,
          'glyph_message_attachments_active_position_unique',
        );
        return true;
      },
    );
  } finally {
    await client.query(`ROLLBACK TO SAVEPOINT ${duplicatePosition}`);
    await client.query(`RELEASE SAVEPOINT ${duplicatePosition}`);
  }

  await client.query(
    `UPDATE glyph_message_attachments SET retired_at=now()
     WHERE owner_id=$1 AND message_id=$2 AND attachment_id=$3`,
    [message.ownerId, message.id, firstAttachment],
  );
  await insertLink(message.ownerId, message.id, secondAttachment, 0);
  const { rows } = await client.query(
    `SELECT attachment_id, position, retired_at
     FROM glyph_message_attachments WHERE owner_id=$1 AND message_id=$2
     ORDER BY attachment_id`,
    [message.ownerId, message.id],
  );
  assert.equal(rows.length, 2);
  assert.ok(
    rows.some((row) => row.attachment_id === firstAttachment && row.retired_at),
  );
  assert.ok(
    rows.some(
      (row) =>
        row.attachment_id === secondAttachment && row.retired_at === null,
    ),
  );
});

test('rehearsal: delivery composite foreign keys reject owner and event mismatches after support keys exist', async () => {
  // Stage two is deliberately rehearsed only inside this rolled-back fixture:
  // Publish stage one's keys before adding these FKs to the real schema.
  await client.query(`ALTER TABLE glyph_deliveries ADD CONSTRAINT
    glyph_deliveries_owner_message_fk FOREIGN KEY (owner_id,message_id)
    REFERENCES glyph_messages(owner_id,id) ON DELETE CASCADE`);
  await client.query(`ALTER TABLE glyph_deliveries ADD CONSTRAINT
    glyph_deliveries_message_event_fk FOREIGN KEY (message_id,event_id)
    REFERENCES glyph_events(message_id,id) ON DELETE CASCADE`);
  const otherMessage = await messageFixture(client.query.bind(client), {
    ownerId: 'other-integrity-owner',
  });
  assert.deepEqual(
    (
      await client.query('SELECT owner_id FROM glyph_messages WHERE id=$1', [
        message.id,
      ])
    ).rows,
    [{ owner_id: 'fixture-owner' }],
  );
  const primaryEventId = fixtureId();
  const otherEventId = fixtureId();
  for (const [eventId, messageId] of [
    [primaryEventId, message.id],
    [otherEventId, otherMessage.id],
  ]) {
    await client.query(
      `INSERT INTO glyph_events(id,message_id,type,source,fingerprint)
       VALUES ($1,$2,'open','integrity-fixture',$1)`,
      [eventId, messageId],
    );
  }

  const insertDelivery = (row) =>
    client.query(
      `INSERT INTO glyph_deliveries
        (id,owner_id,message_id,event_id,type,consent_at,mailbox,rfc_message_id)
       VALUES ($1,$2,$3,$4,$5,now(),'integrity@example.invalid',$6)`,
      [
        fixtureId(),
        row.ownerId,
        row.messageId,
        row.eventId,
        row.type,
        `<${fixtureId()}@integrity.invalid>`,
      ],
    );

  await insertDelivery({
    ownerId: 'fixture-owner',
    messageId: message.id,
    eventId: primaryEventId,
    type: 'valid-owner-event',
  });

  for (const [expectedConstraint, row] of [
    [
      'glyph_deliveries_owner_message_fk',
      {
        ownerId: 'other-integrity-owner',
        messageId: message.id,
        eventId: primaryEventId,
        type: 'wrong-owner',
      },
    ],
    [
      'glyph_deliveries_message_event_fk',
      {
        ownerId: 'fixture-owner',
        messageId: message.id,
        eventId: otherEventId,
        type: 'wrong-event-message',
      },
    ],
  ]) {
    const savepoint = `delivery_reference_${++probeNumber}`;
    await client.query(`SAVEPOINT ${savepoint}`);
    try {
      await assert.rejects(insertDelivery(row), (error) => {
        assert.equal(error.code, '23503');
        assert.equal(error.constraint, expectedConstraint);
        return true;
      });
    } finally {
      await client.query(`ROLLBACK TO SAVEPOINT ${savepoint}`);
      await client.query(`RELEASE SAVEPOINT ${savepoint}`);
    }
  }
});

test('each check and reference preflight is a read-only aggregate with zero fixture violations', async () => {
  for (const contract of [
    ...databaseCheckContracts,
    ...databaseReferenceContracts,
  ]) {
    const { rows } = await client.query(contract.preflightSql);
    assert.equal(Number(rows[0].violations), 0, contract.name);
  }
});

test('semantic manifests exactly cover application primary keys and secondary indexes', async () => {
  const indexes = await client.query(`
    SELECT tbl.relname AS table_name, i.indisprimary AS is_primary,
      i.indisunique AS is_unique, i.indisvalid AS is_valid,
      i.indisready AS is_ready, i.indexprs IS NULL AS has_no_expressions,
      i.indnatts = i.indnkeyatts AS has_no_included_columns,
      am.amname AS access_method,
      regexp_replace(lower(pg_get_expr(i.indpred, i.indrelid)), '[[:space:]]', '', 'g') AS predicate,
      ARRAY(
        SELECT a.attname::text
        FROM unnest(i.indkey::smallint[]) WITH ORDINALITY AS key(attnum, position)
        JOIN pg_attribute a ON a.attrelid = tbl.oid AND a.attnum = key.attnum
        WHERE key.position <= i.indnkeyatts
        ORDER BY key.position
      ) AS key_columns
    FROM pg_index i
    JOIN pg_class tbl ON tbl.oid = i.indrelid
    JOIN pg_class idx ON idx.oid = i.indexrelid
    JOIN pg_am am ON am.oid = idx.relam
    JOIN pg_namespace ns ON ns.oid = tbl.relnamespace
    WHERE ns.nspname = current_schema() AND tbl.relname LIKE 'glyph_%'
    ORDER BY tbl.relname, i.indisprimary DESC
  `);
  const indexSignature = (entry) =>
    JSON.stringify([
      entry.kind,
      entry.table,
      entry.columns,
      entry.accessMethod,
      entry.unique,
      entry.predicate,
    ]);
  const expectedIndexes = [
    ...databasePrimaryKeyContracts.map((contract) => ({
      kind: 'primary',
      table: contract.table,
      columns: contract.columns,
      accessMethod: 'btree',
      unique: true,
      predicate: null,
    })),
    ...databaseIndexContracts.map((contract) => ({
      kind: 'index',
      table: contract.table,
      columns: contract.columns,
      accessMethod: contract.accessMethod,
      unique: contract.unique,
      predicate: contract.predicateExpressions[0] ?? null,
    })),
  ]
    .map(indexSignature)
    .sort();
  const actualIndexes = indexes.rows
    .map((row) => {
      assert.equal(row.is_valid, true, row.table_name);
      assert.equal(row.is_ready, true, row.table_name);
      assert.equal(row.has_no_expressions, true, row.table_name);
      assert.equal(row.has_no_included_columns, true, row.table_name);
      return indexSignature({
        kind: row.is_primary ? 'primary' : 'index',
        table: row.table_name,
        columns: row.key_columns,
        accessMethod: row.access_method,
        unique: row.is_unique,
        predicate: row.predicate
          ? row.predicate.replaceAll(/\s/g, '').toLowerCase()
          : null,
      });
    })
    .sort();
  assert.deepEqual(actualIndexes, expectedIndexes);
});

test('semantic check manifest exactly covers all generated CHECK definitions', async () => {
  const checks = await client.query(`
    SELECT tbl.relname AS table_name, c.conname AS constraint_name
    FROM pg_constraint c
    JOIN pg_class tbl ON tbl.oid = c.conrelid
    JOIN pg_namespace ns ON ns.oid = tbl.relnamespace
    WHERE ns.nspname = current_schema()
      AND tbl.relname LIKE 'glyph_%' AND c.contype = 'c'
    ORDER BY tbl.relname, c.conname
  `);
  assert.deepEqual(
    checks.rows
      .map(
        ({ table_name, constraint_name }) => `${table_name}.${constraint_name}`,
      )
      .sort(),
    databaseCheckContracts
      .map((contract) => `${contract.table}.${contract.name}`)
      .sort(),
  );
});

test('semantic reference manifest covers generated and explicitly rehearsed foreign keys', async () => {
  const foreignKeys = await client.query(`
    SELECT tbl.relname AS table_name, ref.relname AS referenced_table,
      c.convalidated AS validated, c.confdeltype AS delete_action,
      c.confupdtype AS update_action, c.confmatchtype AS match_type,
      c.condeferrable AS deferrable, c.condeferred AS initially_deferred,
      ARRAY(
        SELECT a.attname::text
        FROM unnest(c.conkey) WITH ORDINALITY AS key(attnum, position)
        JOIN pg_attribute a ON a.attrelid = tbl.oid AND a.attnum = key.attnum
        ORDER BY key.position
      ) AS local_columns,
      ARRAY(
        SELECT a.attname::text
        FROM unnest(c.confkey) WITH ORDINALITY AS key(attnum, position)
        JOIN pg_attribute a ON a.attrelid = ref.oid AND a.attnum = key.attnum
        ORDER BY key.position
      ) AS referenced_columns
    FROM pg_constraint c
    JOIN pg_class tbl ON tbl.oid = c.conrelid
    JOIN pg_class ref ON ref.oid = c.confrelid
    JOIN pg_namespace ns ON ns.oid = tbl.relnamespace
    WHERE ns.nspname = current_schema()
      AND tbl.relname LIKE 'glyph_%' AND c.contype = 'f'
  `);
  const referenceSignature = (entry) =>
    JSON.stringify([
      entry.table,
      entry.columns,
      entry.referencedTable,
      entry.referencedColumns,
      entry.deleteAction,
      entry.updateAction,
      entry.matchType,
      entry.deferrable,
      entry.initiallyDeferred,
    ]);
  const expectedReferences = databaseReferenceContracts
    .map((contract) =>
      referenceSignature({
        table: contract.table,
        columns: contract.columns,
        referencedTable: contract.referencedTable,
        referencedColumns: contract.referencedColumns,
        deleteAction: contract.onDelete === 'cascade' ? 'c' : 'a',
        updateAction: 'a',
        matchType: 's',
        deferrable: contract.deferrable,
        initiallyDeferred: false,
      }),
    )
    .sort();
  const actualReferences = foreignKeys.rows
    .map((row) => {
      assert.equal(row.validated, true, row.table_name);
      return referenceSignature({
        table: row.table_name,
        columns: row.local_columns,
        referencedTable: row.referenced_table,
        referencedColumns: row.referenced_columns,
        deleteAction: row.delete_action,
        updateAction: row.update_action,
        matchType: row.match_type,
        deferrable: row.deferrable,
        initiallyDeferred: row.initially_deferred,
      });
    })
    .sort();
  assert.deepEqual(actualReferences, expectedReferences);
});
