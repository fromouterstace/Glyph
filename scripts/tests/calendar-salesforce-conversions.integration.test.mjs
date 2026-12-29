import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { serviceHarness, edge, json } from './helpers/service-harness.mjs';
import { fixtureId } from '../lib/database-fixture.mjs';
import {
  hashOAuthValue,
  sealGmailSecret,
} from '../../artifacts/api-server/src/lib/gmail-oauth-config.ts';
import {
  drainCalendarSalesforceConversions,
  startCalendarSalesforceConversionWorker,
} from '../../artifacts/api-server/src/lib/calendar-salesforce-conversions.ts';

const originalAdmins = process.env.GLYPH_ADMIN_EMAILS;
const identity = {
  organizationId: '00D000000000001AAA',
  userId: '005000000000001AAA',
};
const opportunityId = '006000000000001AAA';
const lead = {
  Id: '00Q000000000001AAA',
  Email: 'stacy@example.invalid',
  Company: 'Frevana',
  FirstName: 'Stacy',
  LastName: 'Bradford',
  IsConverted: false,
};
let h;
let source;
let requests;
let mode;

function provider(_connector, path, init = {}) {
  requests.push({ path, init });
  if (path === '/services/oauth2/userinfo')
    return json({
      organization_id: identity.organizationId,
      user_id: identity.userId,
    });
  if (path.includes('/query?')) {
    const query = new URL(`https://salesforce.invalid${path}`).searchParams.get(
      'q',
    );
    if (query.includes('FROM Lead WHERE Email')) {
      if (mode === 'noMatch') return json({ records: [], done: true });
      if (mode === 'ambiguous')
        return json({
          records: [source, { ...source, Id: '00Q000000000002AAA' }],
          done: true,
        });
      return json({ records: [source], done: true });
    }
    if (query.includes('FROM LeadStatus'))
      return json({
        records: [{ MasterLabel: 'Qualified', IsConverted: true }],
        done: true,
      });
    throw new Error(`Unexpected SOQL: ${query}`);
  }
  if (path === '/services/data/v66.0/sobjects/Lead/describe')
    return json({
      name: 'Lead',
      fields: [
        {
          name: 'Status',
          picklistValues: [
            { value: 'New', active: true },
            { value: 'Qualified', active: true },
          ],
        },
      ],
    });
  if (path.startsWith(`/services/data/v66.0/sobjects/Lead/${lead.Id}?`))
    return json({
      Id: lead.Id,
      IsConverted: source.IsConverted,
      ConvertedOpportunityId: source.ConvertedOpportunityId ?? null,
    });
  if (path === '/services/data/v66.0/actions/standard/convertLead') {
    const input = JSON.parse(init.body).inputs[0];
    expect(input).toMatchObject({
      leadId: lead.Id,
      convertedStatus: 'Qualified',
      doNotCreateOpportunity: false,
      opportunityName: 'Frevana - Meeting',
      sendNotificationEmail: false,
    });
    source = {
      ...source,
      IsConverted: true,
      ConvertedOpportunityId: opportunityId,
    };
    return json([{ isSuccess: true, errors: [] }]);
  }
  throw new Error(`Unexpected Salesforce path: ${path}`);
}

beforeAll(async () => {
  vi.stubEnv(
    'SESSION_SECRET',
    'isolated-fixture-encryption-secret-not-production',
  );
  process.env.GLYPH_ADMIN_EMAILS = 'sender@example.invalid';
  h = await serviceHarness();
});

afterAll(async () => {
  await h?.close();
  if (originalAdmins === undefined) delete process.env.GLYPH_ADMIN_EMAILS;
  else process.env.GLYPH_ADMIN_EMAILS = originalAdmins;
  vi.unstubAllEnvs();
});

beforeEach(() => {
  mode = '';
  source = { ...lead };
  requests = [];
  edge.proxy.mockClear();
  edge.proxy.mockImplementation(provider);
});

async function enqueueConversion(owner, email = 'stacy@example.invalid') {
  const offerId = fixtureId();
  const start = '2026-11-20T18:00:00.000Z';
  const end = '2026-11-20T18:30:00.000Z';
  await h.sql(
    `INSERT INTO glyph_calendar_booking_offers
      (id, owner_id, token_hash, timezone, duration_minutes, offered_slots, state,
       expires_at, booked_start, booked_end, guest_email_hash, google_event_id, booked_at)
     VALUES ($1,$2,$3,'America/Los_Angeles',30,$4::jsonb,'booked',
       now() + interval '1 day',$5,$6,$7,'google-event-fixture',now())`,
    [
      offerId,
      owner,
      hashOAuthValue(`token:${offerId}`),
      JSON.stringify([{ start, end }]),
      start,
      end,
      hashOAuthValue(email),
    ],
  );
  const encryptedPayload = sealGmailSecret(
    JSON.stringify({ guestEmail: email, guestName: 'Stacy Bradford' }),
    `calendar-salesforce-conversion:${owner}:${offerId}`,
  );
  await h.sql(
    `INSERT INTO glyph_calendar_salesforce_conversions (offer_id, encrypted_payload)
     VALUES ($1,$2)`,
    [offerId, encryptedPayload],
  );
  return offerId;
}

async function conversion(offerId) {
  const result = await h.sql(
    'SELECT status, encrypted_payload, opportunity_id, error_code FROM glyph_calendar_salesforce_conversions WHERE offer_id=$1',
    [offerId],
  );
  return result.rows[0];
}

test('converts an exact Lead, stores the Opportunity receipt, and erases guest identity', async () => {
  const offerId = await enqueueConversion(h.identity());
  const queued = await conversion(offerId);
  expect(queued.status).toBe('queued');
  expect(queued.encrypted_payload).not.toContain('stacy@example.invalid');

  await drainCalendarSalesforceConversions(offerId);

  expect(await conversion(offerId)).toMatchObject({
    status: 'converted',
    encrypted_payload: '',
    opportunity_id: opportunityId,
    error_code: null,
  });
  expect(
    requests.filter(({ path }) =>
      path.endsWith('/actions/standard/convertLead'),
    ),
  ).toHaveLength(1);
  await drainCalendarSalesforceConversions(offerId);
  expect(
    requests.filter(({ path }) =>
      path.endsWith('/actions/standard/convertLead'),
    ),
  ).toHaveLength(1);
});

test('the background worker does not poll the production queue in Preview', () => {
  vi.stubEnv('NODE_ENV', 'development');
  const stop = startCalendarSalesforceConversionWorker();
  stop();
  expect(requests).toHaveLength(0);
  vi.unstubAllEnvs();
});

test('records ambiguous matches without creating an Opportunity', async () => {
  mode = 'ambiguous';
  const offerId = await enqueueConversion(h.identity());
  await drainCalendarSalesforceConversions(offerId);
  expect(await conversion(offerId)).toMatchObject({
    status: 'ambiguous',
    encrypted_payload: '',
    opportunity_id: null,
  });
  expect(
    requests.some(({ path }) => path.endsWith('/actions/standard/convertLead')),
  ).toBe(false);
});

test('does not use the shared Salesforce connection for a non-admin booking owner', async () => {
  process.env.GLYPH_ADMIN_EMAILS = 'admin@example.invalid';
  const offerId = await enqueueConversion(h.identity());
  await drainCalendarSalesforceConversions(offerId);
  expect(await conversion(offerId)).toMatchObject({
    status: 'blocked',
    encrypted_payload: '',
    error_code: 'administrator_access_required',
  });
  expect(requests).toHaveLength(0);
  process.env.GLYPH_ADMIN_EMAILS = 'sender@example.invalid';
});
