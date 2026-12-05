import { beforeAll, afterAll, beforeEach, expect, test, vi } from 'vitest';
import { isolatedDatabase } from '../lib/database-fixture.mjs';
let database;
beforeAll(async () => {
  database = await isolatedDatabase();
});
afterAll(async () => {
  await database?.close();
});
const mock = vi.hoisted(() => ({ proxy: vi.fn() }));
vi.mock('@replit/connectors-sdk', () => ({
  ReplitConnectors: class {
    proxy(...args) {
      return mock.proxy(...args);
    }
  },
}));
import { convertLeadForBookedMeeting } from '../../artifacts/api-server/src/lib/salesforce-lead-conversion';

const leadId = '00Q000000000001AAA';
const opportunityId = '006000000000001AAA';
const identity = {
  organizationId: '00D000000000001AAA',
  userId: '005000000000001AAA',
};
const lead = {
  Id: leadId,
  Email: 'stacy@example.invalid',
  Company: 'Frevana',
  FirstName: 'Stacy',
  LastName: 'Bradford',
  IsConverted: false,
};
let requests;
let state;
let mode;

const json = (value, status = 200) =>
  new Response(JSON.stringify(value), { status });

function provider(_connector, path, init = {}) {
  requests.push({ path, init });
  if (path === '/services/oauth2/userinfo')
    return json({
      organization_id:
        mode === 'identityChanged' && requests.length > 1
          ? '00D000000000002AAA'
          : identity.organizationId,
      user_id: identity.userId,
    });
  if (path.includes('/query?')) return conversionQuery(path);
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
  if (path.startsWith(`/services/data/v66.0/sobjects/Lead/${leadId}?`))
    return json({
      Id: leadId,
      IsConverted: state.IsConverted,
      ConvertedOpportunityId: state.ConvertedOpportunityId ?? null,
    });
  if (path === '/services/data/v66.0/actions/standard/convertLead') {
    expect(init.method).toBe('POST');
    const body = JSON.parse(init.body);
    expect(body.inputs).toHaveLength(1);
    const input = body.inputs[0];
    expect(input).toMatchObject({
      leadId,
      convertedStatus: 'Qualified',
      doNotCreateOpportunity: false,
      opportunityName: 'Frevana - Meeting',
      sendNotificationEmail: false,
    });
    if (mode === 'rejected')
      return json([
        {
          isSuccess: false,
          errors: [{ statusCode: 'FIELD_CUSTOM_VALIDATION_EXCEPTION' }],
        },
      ]);
    state = {
      ...state,
      IsConverted: true,
      ConvertedOpportunityId: opportunityId,
    };
    if (mode === 'lostResponse') throw new Error('Provider response was lost');
    return json([{ isSuccess: true, errors: [] }]);
  }
  throw new Error(`Unexpected Salesforce path: ${path}`);
}

function conversionQuery(path) {
  const query = new URL(`https://salesforce.invalid${path}`).searchParams.get(
    'q',
  );
  if (query.includes('FROM Lead WHERE Email')) {
    if (mode === 'noMatch') return json({ records: [], done: true });
    if (mode === 'ambiguous')
      return json({
        records: [lead, { ...lead, Id: '00Q000000000002AAA' }],
        done: true,
      });
    return json({ records: [state], done: true });
  }
  if (query.includes('FROM LeadStatus'))
    return json({
      records: [{ MasterLabel: 'Qualified', IsConverted: true }],
      done: true,
    });
  throw new Error(`Unexpected SOQL: ${query}`);
}

beforeEach(() => {
  requests = [];
  mode = '';
  state = { ...lead };
  mock.proxy.mockReset();
  mock.proxy.mockImplementation(provider);
});

test('converts one exact-email Lead with a Salesforce active converted status', async () => {
  await expect(
    convertLeadForBookedMeeting(
      'stacy@example.invalid',
      'Stacy Bradford',
      identity,
    ),
  ).resolves.toEqual({ status: 'converted', opportunityId });
  expect(
    requests.filter(({ path }) =>
      path.endsWith('/actions/standard/convertLead'),
    ),
  ).toHaveLength(1);
});

test('does not convert when no exact-email Lead exists', async () => {
  mode = 'noMatch';
  await expect(
    convertLeadForBookedMeeting(
      'stacy@example.invalid',
      'Stacy Bradford',
      identity,
    ),
  ).resolves.toEqual({ status: 'no_match' });
  expect(
    requests.some(({ path }) => path.endsWith('/actions/standard/convertLead')),
  ).toBe(false);
});

test('does not choose between multiple Leads with the same email', async () => {
  mode = 'ambiguous';
  await expect(
    convertLeadForBookedMeeting(
      'stacy@example.invalid',
      'Stacy Bradford',
      identity,
    ),
  ).resolves.toEqual({ status: 'ambiguous' });
  expect(
    requests.some(({ path }) => path.endsWith('/actions/standard/convertLead')),
  ).toBe(false);
});

test('does not create another Opportunity for an already converted Lead', async () => {
  state = {
    ...lead,
    IsConverted: true,
    ConvertedOpportunityId: opportunityId,
  };
  await expect(
    convertLeadForBookedMeeting(
      'stacy@example.invalid',
      'Stacy Bradford',
      identity,
    ),
  ).resolves.toEqual({ status: 'already_converted', opportunityId });
  expect(
    requests.some(({ path }) => path.endsWith('/actions/standard/convertLead')),
  ).toBe(false);
});

test('reconciles a lost conversion response from Salesforce Lead state', async () => {
  mode = 'lostResponse';
  await expect(
    convertLeadForBookedMeeting(
      'stacy@example.invalid',
      'Stacy Bradford',
      identity,
    ),
  ).resolves.toEqual({ status: 'already_converted', opportunityId });
});

test('holds a rejected conversion instead of pretending it succeeded', async () => {
  mode = 'rejected';
  await expect(
    convertLeadForBookedMeeting(
      'stacy@example.invalid',
      'Stacy Bradford',
      identity,
    ),
  ).rejects.toMatchObject({ code: 'conversion_rejected' });
});

test('stops before conversion if the Salesforce connection changes', async () => {
  mode = 'identityChanged';
  await expect(
    convertLeadForBookedMeeting(
      'stacy@example.invalid',
      'Stacy Bradford',
      identity,
    ),
  ).rejects.toMatchObject({ code: 'connection_changed' });
  expect(
    requests.some(({ path }) => path.endsWith('/actions/standard/convertLead')),
  ).toBe(false);
});
