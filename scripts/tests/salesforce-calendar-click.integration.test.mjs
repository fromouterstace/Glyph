import { afterAll, afterEach, beforeAll, expect, test } from 'vitest';
import {
  serviceHarness,
  edge,
  json,
  defaultProvider,
} from './helpers/service-harness.mjs';
import { messageFixture } from '../lib/database-fixture.mjs';

const priorAdmins = process.env.GLYPH_ADMIN_EMAILS;
const priorNodeEnv = process.env.NODE_ENV;
process.env.GLYPH_ADMIN_EMAILS = 'admin@example.invalid';
const recordId = (prefix, n = 1) =>
  prefix + String(n).padStart(12, '0') + 'AAA';
const calendarUrl = 'https://calendar.notion.so/meet/stacybradford/chat';
let h;
let worker;
let tracking;
let providerMode = 'valid';
let leadIds = [recordId('00Q')];
let leadChecked = false;
let patches = [];
let providerCalls = [];

function provider(integration, path, init) {
  if (integration !== 'salesforce')
    return defaultProvider(integration, path, init);
  providerCalls.push({ path, method: init?.method ?? 'GET' });
  if (path === '/services/oauth2/userinfo')
    return json({
      organization_id: recordId('00D'),
      user_id: recordId('005'),
    });
  if (path.endsWith('/sobjects/Lead/describe')) {
    return json({
      updateable: providerMode !== 'fieldDenied',
      fields: [
        {
          name: 'Calendar_to_LinkedIn_Task__c',
          createable: false,
          updateable: providerMode !== 'fieldDenied',
          type: 'boolean',
        },
      ],
    });
  }
  if (path.includes('/query?')) {
    const query = new URL(path, 'https://unused.invalid').searchParams.get('q');
    if (!query?.includes('FROM Lead'))
      throw new Error(`Unexpected query ${query}`);
    if (providerMode === 'noLead') return json({ records: [], done: true });
    const rows = leadIds.map((id) => ({
      Id: id,
      Calendar_to_LinkedIn_Task__c: leadChecked,
    }));
    return json({ records: rows, done: true });
  }
  if (path.includes('/sobjects/Lead/') && path.includes('?fields=')) {
    return json({
      Id: leadIds[0],
      Calendar_to_LinkedIn_Task__c: leadChecked,
    });
  }
  if (path.includes('/sobjects/Lead/') && init?.method === 'PATCH') {
    const body = JSON.parse(init.body);
    expect(body).toEqual({ Calendar_to_LinkedIn_Task__c: true });
    patches.push(body);
    leadChecked = true;
    return new Response(null, { status: 204 });
  }
  throw new Error(`Unexpected Salesforce path ${path}`);
}

beforeAll(async () => {
  h = await serviceHarness();
  edge.proxy.mockImplementation(provider);
  edge.getUser.mockImplementation(async (id) => ({
    emailAddresses: [
      {
        emailAddress:
          id === 'system_admin'
            ? 'admin@example.invalid'
            : 'unprivileged@example.invalid',
        verification: { status: 'verified' },
      },
    ],
  }));
  worker =
    await import('../../artifacts/api-server/src/lib/salesforce-calendar-click-worker.ts');
  tracking =
    await import('../../artifacts/api-server/src/routes/glyph-tracking.ts');
});

afterEach(async () => {
  await h.sql(
    'TRUNCATE glyph_salesforce_calendar_click_deliveries,glyph_salesforce_calendar_click_settings,glyph_deliveries,glyph_events,glyph_links,glyph_tracking_budgets,glyph_settings,glyph_messages CASCADE',
  );
  providerMode = 'valid';
  leadIds = [recordId('00Q')];
  leadChecked = false;
  patches = [];
  providerCalls = [];
  if (priorNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = priorNodeEnv;
});

afterAll(async () => {
  await h?.close();
  if (priorAdmins === undefined) delete process.env.GLYPH_ADMIN_EMAILS;
  else process.env.GLYPH_ADMIN_EMAILS = priorAdmins;
  if (priorNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = priorNodeEnv;
});

async function turnOnEmailAlerts(ownerId) {
  await h.sql(
    `INSERT INTO glyph_settings(owner_id,email_alerts,email_alerts_since,alert_mailbox,notify_clicks)
     VALUES($1,true,now(),'sender@example.invalid',false)`,
    [ownerId],
  );
}

async function enableWorkflow(url = calendarUrl) {
  const ownerId = 'system_admin';
  await turnOnEmailAlerts(ownerId);
  process.env.NODE_ENV = 'production';
  const response = await h.request('/salesforce/settings', {
    user: ownerId,
    method: 'PUT',
    body: { calendarClickEnabled: true, calendarClickUrl: url },
  });
  process.env.NODE_ENV = priorNodeEnv ?? 'test';
  return response;
}

async function createMessage(ownerId, emails) {
  const message = await messageFixture(h.sql, { ownerId, clicks: true });
  await h.sql(
    `UPDATE glyph_messages
       SET recipient_email=$2,to_emails=$3,cc_emails=$4,bcc_emails=$5
     WHERE id=$1`,
    [
      message.id,
      emails[0],
      emails,
      [],
      [],
    ],
  );
  return message;
}

test('activation requires HTTPS, email-alert consent, admin access and an updateable Boolean field', async () => {
  const noConsent = await h.request('/salesforce/settings', {
    user: 'system_admin',
    method: 'PUT',
    body: { calendarClickEnabled: true, calendarClickUrl: calendarUrl },
  });
  expect(noConsent.status).toBe(409);
  expect(providerCalls).toHaveLength(0);

  await turnOnEmailAlerts('system_admin');
  const insecure = await h.request('/salesforce/settings', {
    user: 'system_admin',
    method: 'PUT',
    body: {
      calendarClickEnabled: true,
      calendarClickUrl: 'http://calendar.notion.so/meet/stacybradford/chat',
    },
  });
  expect(insecure.status).toBe(409);
  expect(providerCalls).toHaveLength(0);

  process.env.NODE_ENV = 'production';
  const nonAdmin = await h.request('/salesforce/settings', {
    user: 'non_admin',
    method: 'PUT',
    body: { calendarClickEnabled: true, calendarClickUrl: calendarUrl },
  });
  expect(nonAdmin.status).toBe(403);
  expect(providerCalls).toHaveLength(0);

  providerMode = 'fieldDenied';
  process.env.NODE_ENV = 'production';
  const deniedField = await h.request('/salesforce/settings', {
    user: 'system_admin',
    method: 'PUT',
    body: { calendarClickEnabled: true, calendarClickUrl: calendarUrl },
  });
  expect(deniedField.status).toBe(409);
  expect((await h.sql('SELECT * FROM glyph_salesforce_calendar_click_settings')).rows).toHaveLength(0);
  expect(patches).toHaveLength(0);
});

test('one exact tracked click sets only the checkbox on one exact-email Lead and queues one alert', async () => {
  const enabled = await enableWorkflow();
  expect(enabled.status).toBe(200);
  const message = await createMessage('system_admin', ['lead@example.invalid']);
  expect(
    await tracking.recordSignal(
      message.id,
      'click',
      'Mozilla/5.0',
      `${calendarUrl}?utm_source=mail`,
    ),
  ).toBe(true);
  const queued = await h.sql(
    'SELECT * FROM glyph_salesforce_calendar_click_deliveries WHERE message_id=$1',
    [message.id],
  );
  expect(queued.rows).toHaveLength(1);
  expect(
    (
      await h.sql(
      "SELECT type FROM glyph_deliveries WHERE message_id=$1 AND type='click'",
      [message.id],
      )
    ).rows,
  ).toHaveLength(1);
  await worker.runSalesforceCalendarClickBatch();
  expect(patches).toEqual([{ Calendar_to_LinkedIn_Task__c: true }]);
  const saved = await h.sql(
    'SELECT status,lead_id FROM glyph_salesforce_calendar_click_deliveries WHERE message_id=$1',
    [message.id],
  );
  expect(saved.rows[0]).toMatchObject({
    status: 'sent',
    lead_id: leadIds[0],
  });
});

test('group recipients and duplicate Salesforce Leads never receive guessed checkbox updates', async () => {
  expect((await enableWorkflow()).status).toBe(200);
  const groupMessage = await createMessage('system_admin', [
    'lead@example.invalid',
    'other@example.invalid',
  ]);
  await tracking.recordSignal(
    groupMessage.id,
    'click',
    'Mozilla/5.0',
    calendarUrl,
  );
  await worker.runSalesforceCalendarClickBatch();
  let state = await h.sql(
    'SELECT status,error_code FROM glyph_salesforce_calendar_click_deliveries WHERE message_id=$1',
    [groupMessage.id],
  );
  expect(state.rows[0]).toMatchObject({
    status: 'unmatched',
    error_code: 'ambiguous_recipient',
  });
  expect(providerCalls).toHaveLength(2);
  expect(patches).toHaveLength(0);

  leadIds = [recordId('00Q'), recordId('00Q', 2)];
  const duplicateMessage = await createMessage('system_admin', [
    'lead@example.invalid',
  ]);
  await tracking.recordSignal(
    duplicateMessage.id,
    'click',
    'Mozilla/5.0',
    calendarUrl,
  );
  await worker.runSalesforceCalendarClickBatch();
  state = await h.sql(
    'SELECT status,error_code FROM glyph_salesforce_calendar_click_deliveries WHERE message_id=$1',
    [duplicateMessage.id],
  );
  expect(state.rows[0]).toMatchObject({
    status: 'blocked',
    error_code: 'ambiguous_lead',
  });
  expect(patches).toHaveLength(0);
});

test('automated scans and withdrawn email consent do not enqueue or update Salesforce', async () => {
  expect((await enableWorkflow()).status).toBe(200);
  const scannedMessage = await createMessage('system_admin', [
    'lead@example.invalid',
  ]);
  await tracking.recordSignal(
    scannedMessage.id,
    'click',
    'Proofpoint scanner',
    calendarUrl,
  );
  expect(
    await h.sql(
      'SELECT message_id FROM glyph_salesforce_calendar_click_deliveries',
    ),
  ).toHaveLength(0);

  const message = await createMessage('system_admin', ['lead@example.invalid']);
  await tracking.recordSignal(message.id, 'click', 'Mozilla/5.0', calendarUrl);
  await h.sql(
    "UPDATE glyph_settings SET email_alerts_since=now()+interval '1 hour' WHERE owner_id='system_admin'",
  );
  await worker.runSalesforceCalendarClickBatch();
  const row = await h.sql(
    'SELECT status,error_code FROM glyph_salesforce_calendar_click_deliveries WHERE message_id=$1',
    [message.id],
  );
  expect(row.rows[0]).toMatchObject({
    status: 'suppressed',
    error_code: 'consent_or_link_changed',
  });
  expect(patches).toHaveLength(0);
});

test('the status read exposes only owner-specific counts and disabling suppresses pending work', async () => {
  expect((await enableWorkflow()).status).toBe(200);
  const message = await createMessage('system_admin', ['lead@example.invalid']);
  await tracking.recordSignal(message.id, 'click', 'Mozilla/5.0', calendarUrl);
  const status = await h.request('/salesforce/settings', {
    user: 'system_admin',
  });
  expect(status.status).toBe(200);
  expect(await status.json()).toMatchObject({
    calendarClickEnabled: true,
    calendarClickCounts: { pending: 1 },
  });
  process.env.NODE_ENV = 'production';
  const disabled = await h.request('/salesforce/settings', {
    user: 'system_admin',
    method: 'PUT',
    body: { calendarClickEnabled: false },
  });
  expect(disabled.status).toBe(200);
  const row = await h.sql(
    'SELECT status,error_code FROM glyph_salesforce_calendar_click_deliveries WHERE message_id=$1',
    [message.id],
  );
  expect(row.rows[0]).toMatchObject({
    status: 'suppressed',
    error_code: 'workflow_disabled',
  });
  expect(patches).toHaveLength(0);
});
