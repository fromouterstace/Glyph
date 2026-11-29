import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { serviceHarness, edge, json } from './helpers/service-harness.mjs';
import { messageFixture } from '../lib/database-fixture.mjs';
import {
  calendarEventsOwnedScope,
  calendarFreeBusyScope,
  gmailScopes,
  hashOAuthValue,
} from '../../artifacts/api-server/src/lib/gmail-oauth-config.ts';
import { drainCalendarConfirmations } from '../../artifacts/api-server/src/lib/calendar-confirmations.ts';

let h;
const realFetch = globalThis.fetch;
const accounts = new Map();
const calls = [];
let google;
let scopes;
let refreshStatus;
let revokeStatus;
let mailboxResponse;
let calendarResponse;
let calendarEventResponse;
const calendarEvents = new Map();
const calendarEventRequests = [];
let tokenHook;

async function oauthTokenResponse(init) {
  const body = new URLSearchParams(init.body);
  const refresh = body.get('grant_type') === 'refresh_token';
  const owner = refresh ? body.get('refresh_token').slice(8) : body.get('code');
  if (tokenHook) await tokenHook(owner);
  if (refresh && refreshStatus !== 200) return json({}, refreshStatus);
  return json({
    access_token: `access:${owner}`,
    refresh_token: `refresh:${owner}`,
    token_type: 'Bearer',
    expires_in: 3600,
    scope: scopes.join(' '),
  });
}

function calendarEventLookup(owner, target, init) {
  calendarEventRequests.push({ owner, target, method: init.method });
  const eventId = target.split('/events/')[1];
  const event = calendarEvents.get(eventId);
  return event ? json(event) : json({ error: 'not found' }, 404);
}

beforeAll(async () => {
  vi.stubEnv('GOOGLE_GMAIL_CLIENT_ID', 'fixture-client');
  vi.stubEnv('GOOGLE_GMAIL_CLIENT_SECRET', 'fixture-client-secret');
  vi.stubEnv(
    'SESSION_SECRET',
    'isolated-fixture-encryption-secret-not-production',
  );
  vi.stubEnv('GLYPH_GMAIL_OAUTH_ORIGIN', 'https://glyph.example');
  h = await serviceHarness();
  google = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async (url, init) => {
      const target = String(url);
      if (
        !target.startsWith('https://oauth2.googleapis.com/') &&
        !target.startsWith('https://gmail.googleapis.com/') &&
        !target.startsWith('https://www.googleapis.com/calendar/')
      )
        return realFetch(url, init);
      calls.push({ target, init });
      if (target.endsWith('/revoke')) return json({}, revokeStatus);
      if (target.endsWith('/token')) {
        return oauthTokenResponse(init);
      }
      const token = new Headers(init.headers).get('Authorization');
      const owner = token?.slice('Bearer access:'.length);
      if (!accounts.has(owner))
        throw new Error('Unexpected or cross-owner OAuth token');
      if (target.endsWith('/profile'))
        return json({ emailAddress: accounts.get(owner) });
      if (target.endsWith('/freeBusy')) return calendarResponse(owner, init);
      if (target.includes('/events?')) {
        const event = JSON.parse(init.body);
        calendarEventRequests.push({
          owner,
          target,
          method: init.method,
          event,
        });
        calendarEvents.set(event.id, event);
        return calendarEventResponse(owner, target, init, event);
      }
      if (target.includes('/events/')) {
        return calendarEventLookup(owner, target, init);
      }
      return mailboxResponse(owner, target, init);
    });
});

beforeEach(() => {
  scopes = gmailScopes;
  refreshStatus = 200;
  revokeStatus = 200;
  mailboxResponse = (_owner, url) =>
    url.includes('/messages/send')
      ? json({ id: 'sent-from-personal-gmail' })
      : json({ messages: [] });
  calendarResponse = () => json({ calendars: { primary: { busy: [] } } });
  calendarEventResponse = (_owner, _url, _init, event) => json(event);
  calendarEvents.clear();
  calendarEventRequests.length = 0;
  calls.length = 0;
  tokenHook = null;
  edge.getUser.mockImplementation(async (id) => ({
    emailAddresses: [
      { emailAddress: accounts.get(id), verification: { status: 'verified' } },
    ],
  }));
});

afterAll(async () => {
  google?.mockRestore();
  await h?.close();
  vi.unstubAllEnvs();
});

function account() {
  const owner = h.identity();
  accounts.set(owner, `${owner}@example.invalid`);
  return owner;
}

async function start(owner, session = 'test-session') {
  const response = await h.request('/gmail/authorization', {
    user: owner,
    session,
    method: 'POST',
  });
  expect(response.status, await response.clone().text()).toBe(200);
  return new URL((await response.json()).authorizationUrl);
}

async function startCalendar(owner) {
  const response = await h.request('/calendar/authorization', {
    user: owner,
    method: 'POST',
  });
  expect(response.status, await response.clone().text()).toBe(200);
  return new URL((await response.json()).authorizationUrl);
}

async function startCalendarBooking(owner) {
  const response = await h.request('/calendar/booking-authorization', {
    user: owner,
    method: 'POST',
  });
  expect(response.status, await response.clone().text()).toBe(200);
  return new URL((await response.json()).authorizationUrl);
}

async function callback(owner, state, extra = {}) {
  const query = new URLSearchParams({ state, code: owner, ...extra.query });
  return h.request(`/gmail/oauth/callback?${query}`, {
    user: owner,
    redirect: 'manual',
    ...extra.options,
  });
}

async function connect(owner) {
  const url = await start(owner);
  const response = await callback(owner, url.searchParams.get('state'));
  expect(response.status).toBe(303);
  expect(response.headers.get('location')).toBe(
    'https://glyph.example/gmail?gmail=connected',
  );
  return owner;
}

test('HEAD cannot consume OAuth state or exchange a code; GET still completes it', async () => {
  const owner = account();
  const url = await start(owner);
  const state = url.searchParams.get('state');
  const providerCalls = calls.length;
  const response = await callback(owner, state, {
    options: { method: 'HEAD' },
  });
  expect(response.status).toBe(405);
  expect(response.headers.get('allow')).toBe('GET');
  expect(await response.text()).toBe('');
  expect(calls).toHaveLength(providerCalls);
  const pending = await h.sql(
    'SELECT claimed_at FROM glyph_gmail_oauth_states WHERE owner_id=$1',
    [owner],
  );
  expect(pending.rows[0].claimed_at).toBeNull();
  const completed = await callback(owner, state);
  expect(completed.status).toBe(303);
  expect(completed.headers.get('location')).toContain('gmail=connected');
});

async function connectCalendar(owner) {
  scopes = [...gmailScopes, calendarFreeBusyScope];
  const url = await startCalendar(owner);
  const response = await callback(owner, url.searchParams.get('state'));
  expect(response.headers.get('location')).toContain('calendar=connected');
  return owner;
}

async function connectCalendarBooking(owner) {
  await connectCalendar(owner);
  scopes = [...gmailScopes, calendarFreeBusyScope, calendarEventsOwnedScope];
  const url = await startCalendarBooking(owner);
  const response = await callback(owner, url.searchParams.get('state'));
  expect(response.status).toBe(303);
  expect(response.headers.get('location')).toBe(
    'https://glyph.example/availability?calendarBooking=connected',
  );
  return owner;
}

function bookingFixtureSlot() {
  return {
    start: '2026-11-16T17:00:00.000Z',
    end: '2026-11-16T17:30:00.000Z',
  };
}

async function saveHoursForBooking(owner) {
  const response = await h.request('/calendar/availability', {
    user: owner,
    method: 'PATCH',
    body: {
      timezone: 'America/Los_Angeles',
      days: [1],
      startTime: '09:00',
      endTime: '10:00',
      slotMinutes: 30,
    },
  });
  expect(response.status, await response.clone().text()).toBe(200);
}

async function confirmedBooking() {
  const owner = await connectCalendarBooking(account());
  await saveHoursForBooking(owner);
  const slot = bookingFixtureSlot();
  const token = await createBookingOffer(owner, slot);
  const resource = `/public/calendar/bookings/${token}`;
  const input = {
    start: slot.start,
    guestName: 'Ada Guest',
    guestEmail: 'ada@guest.example',
    confirm: true,
  };
  const response = await h.request(resource, { method: 'POST', body: input });
  expect(response.status, await response.clone().text()).toBe(201);
  expect((await response.json()).confirmationStatus).toBe('pending');
  const rows = await h.sql(
    'SELECT id FROM glyph_calendar_booking_offers WHERE token_hash=$1',
    [hashOAuthValue(token)],
  );
  return { owner, resource, input, id: rows.rows[0].id };
}

async function createBookingOffer(owner, slot) {
  const response = await h.request('/calendar/booking-offers', {
    user: owner,
    method: 'POST',
    body: {
      startDate: '2026-11-16',
      days: 1,
      durationMinutes: 30,
      slots: [slot],
    },
  });
  expect(response.status, await response.clone().text()).toBe(201);
  const bookingUrl = new URL((await response.json()).bookingUrl);
  expect(bookingUrl.origin).toBe('https://glyph.example');
  const token = bookingUrl.pathname.split('/').at(-1);
  expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  return token;
}

test('a disabled Google Calendar API is diagnosed without removing Gmail authorization', async () => {
  const owner = await connectCalendar(account());
  calendarResponse = () =>
    json(
      {
        error: {
          errors: [{ reason: 'accessNotConfigured' }],
          message: 'private provider detail',
        },
      },
      403,
    );
  const response = await h.request('/calendar/slots', {
    user: owner,
    method: 'POST',
    body: { startDate: '2026-11-16', days: 3, durationMinutes: 30 },
  });
  expect(response.status).toBe(503);
  const body = await response.json();
  expect(body.error).toContain('administrator must enable Google Calendar API');
  expect(body.error).not.toContain('private provider detail');
  const [{ has_tokens }] = (
    await h.sql(
      'SELECT encrypted_tokens IS NOT NULL AS has_tokens FROM glyph_gmail_connections WHERE owner_id=$1',
      [owner],
    )
  ).rows;
  expect(has_tokens).toBe(true);
});

test('a Calendar-only authorization rejection leaves the Gmail grant intact', async () => {
  const owner = await connectCalendar(account());
  calendarResponse = () =>
    json({ error: { errors: [{ reason: 'authError' }] } }, 401);
  const response = await h.request('/calendar/slots', {
    user: owner,
    method: 'POST',
    body: { startDate: '2026-11-16', days: 3, durationMinutes: 30 },
  });
  expect(response.status).toBe(409);
  const { personalGmailConnection } =
    await import('../../artifacts/api-server/src/lib/gmail-oauth-transport.ts');
  expect((await personalGmailConnection(owner)).encryptedTokens).toBeTruthy();
  expect(
    (await h.request('/gmail/authorization', { user: owner })).status,
  ).toBe(200);
});

test('malformed Google busy intervals fail closed rather than suggesting a conflicting time', async () => {
  const owner = await connectCalendar(account());
  calendarResponse = () =>
    json({
      calendars: {
        primary: {
          busy: [{ start: 'invalid', end: '2026-11-16T18:00:00.000Z' }],
        },
      },
    });
  const response = await h.request('/calendar/slots', {
    user: owner,
    method: 'POST',
    body: { startDate: '2026-11-16', days: 3, durationMinutes: 30 },
  });
  expect(response.status).toBe(502);
  const body = await response.json();
  expect(body.error).toContain('No availability was suggested');
  expect(body.slots).toBeUndefined();
});

test('Glyph label import uses the real personal Gmail transport and stores owner-scoped contacts', async () => {
  const owner = await connect(account());
  mailboxResponse = (_user, target) => {
    const path = new URL(target).pathname;
    if (path.endsWith('/labels'))
      return json({ labels: [{ id: 'glyph-label', name: 'Glyph' }] });
    if (path.endsWith('/messages'))
      return json({ messages: [{ id: 'personal-labeled-message' }] });
    if (path.endsWith('/messages/personal-labeled-message'))
      return json({
        id: 'personal-labeled-message',
        internalDate: String(edge.now),
        labelIds: ['glyph-label'],
        payload: {
          mimeType: 'text/plain',
          headers: [
            { name: 'From', value: 'Grace Hopper <grace@example.invalid>' },
            { name: 'To', value: accounts.get(owner) },
            { name: 'Subject', value: 'Personal label import fixture' },
          ],
          body: { data: Buffer.from('Fixture text').toString('base64url') },
        },
      });
    throw new Error('Unexpected personal Gmail import request');
  };
  const result = await h.request('/label-import', {
    user: owner,
    method: 'POST',
  });
  expect(result.status, await result.clone().text()).toBe(200);
  expect(calls.some((call) => call.target.endsWith('/labels'))).toBe(true);
  const contacts = await (await h.request('/contacts', { user: owner })).json();
  expect(contacts.total).toBe(1);
  expect(contacts.contacts[0]).toMatchObject({
    firstName: 'Grace',
    lastName: 'Hopper',
    email: 'grace@example.invalid',
    emailSuffix: 'example.invalid',
  });
  const sharedContacts = await (
    await h.request('/contacts', { user: account() })
  ).json();
  expect(sharedContacts.total).toBe(1);
  expect(sharedContacts.contacts[0].canEdit).toBe(false);
});

test('personal label discovery keeps writes, unexpected paths and cross-owner access blocked', async () => {
  const owner = await connect(account());
  const [{ generation }] = (
    await h.sql(
      'SELECT generation FROM glyph_gmail_connections WHERE owner_id=$1',
      [owner],
    )
  ).rows;
  const { personalGmailRequest } =
    await import('../../artifacts/api-server/src/lib/gmail-oauth-transport.ts');
  const before = calls.length;
  for (const [path, method] of [
    ['/labels', 'POST'],
    ['/labels', 'PATCH'],
    ['/labels', 'DELETE'],
    ['/labels/another-label', 'GET'],
    ['/labels?unexpected=value', 'GET'],
    ['/labels#fragment', 'GET'],
    ['//attacker.invalid/labels', 'GET'],
  ])
    await expect(
      personalGmailRequest(owner, generation, path, { method }),
    ).rejects.toMatchObject({ status: 400 });
  await expect(
    personalGmailRequest(account(), generation, '/labels'),
  ).rejects.toThrow();
  expect(calls).toHaveLength(before);
  mailboxResponse = () => json({ labels: [] });
  expect(
    await (
      await personalGmailRequest(owner, generation, '/labels', {
        method: 'GET',
      })
    ).json(),
  ).toEqual({ labels: [] });
});

test('authorization is explicit, same-origin, session-bound and uses PKCE with only Gmail read/send scopes', async () => {
  const owner = account();
  expect((await h.request('/gmail/authorization')).status).toBe(401);
  expect(
    (
      await h.request('/gmail/authorization', {
        user: owner,
        session: null,
        method: 'POST',
      })
    ).status,
  ).toBe(401);
  expect(
    (
      await h.request('/gmail/authorization', {
        user: owner,
        method: 'POST',
        headers: { origin: 'https://evil.invalid' },
      })
    ).status,
  ).toBe(403);
  const url = await start(owner);
  expect(url.origin).toBe('https://accounts.google.com');
  expect(url.searchParams.get('scope').split(' ')).toEqual(gmailScopes);
  expect(url.searchParams.get('code_challenge_method')).toBe('S256');
  expect(url.searchParams.get('redirect_uri')).toBe(
    'https://glyph.example/api/glyph/gmail/oauth/callback',
  );
  const state = url.searchParams.get('state');
  expect((await callback(account(), state)).headers.get('location')).toContain(
    'gmail=failed',
  );
  expect(
    (
      await callback(owner, state, { options: { session: 'other-session' } })
    ).headers.get('location'),
  ).toContain('gmail=failed');
  expect(calls).toHaveLength(0);
  const result = await callback(owner, state);
  expect(result.headers.get('location')).toContain('gmail=connected');
  const tokenBody = new URLSearchParams(
    calls.find((call) => call.target.endsWith('/token')).init.body,
  );
  const { createHash } = await import('node:crypto');
  expect(
    createHash('sha256')
      .update(tokenBody.get('code_verifier'))
      .digest('base64url'),
  ).toBe(url.searchParams.get('code_challenge'));
  expect((await callback(owner, state)).headers.get('location')).toContain(
    'gmail=failed',
  );
  expect(calls.filter((call) => call.target.endsWith('/token'))).toHaveLength(
    1,
  );
});

test('Calendar authorization is per-user, incremental, and stores only free/busy permission', async () => {
  const owner = account();
  const url = await startCalendar(owner);
  expect(url.searchParams.get('scope').split(' ')).toEqual([
    ...gmailScopes,
    calendarFreeBusyScope,
  ]);
  expect(url.searchParams.get('include_granted_scopes')).toBe('true');
  scopes = [...gmailScopes, calendarFreeBusyScope];
  const result = await callback(owner, url.searchParams.get('state'));
  expect(result.headers.get('location')).toBe(
    'https://glyph.example/availability?calendar=connected',
  );
  const { calendarAuthorizationStatus } =
    await import('../../artifacts/api-server/src/lib/gmail-oauth.ts');
  expect(await calendarAuthorizationStatus(owner)).toMatchObject({
    connected: true,
    email: accounts.get(owner),
    calendarConnected: true,
  });
});

test('a declined Calendar scope returns to availability without granting Calendar access', async () => {
  const owner = account();
  const url = await startCalendar(owner);
  scopes = [...gmailScopes];
  const result = await callback(owner, url.searchParams.get('state'));
  expect(result.headers.get('location')).toBe(
    'https://glyph.example/availability?calendar=failed',
  );
  const { calendarAuthorizationStatus } =
    await import('../../artifacts/api-server/src/lib/gmail-oauth.ts');
  expect(await calendarAuthorizationStatus(owner)).toMatchObject({
    connected: false,
    calendarConnected: false,
  });
});

test('availability settings are owner-scoped and reject malformed custom hours', async () => {
  const owner = account();
  const preferences = {
    timezone: 'America/Los_Angeles',
    days: [1, 3, 5],
    startTime: '10:00',
    endTime: '15:30',
    slotMinutes: 45,
  };
  expect((await h.request('/calendar/availability')).status).toBe(401);
  const saved = await h.request('/calendar/availability', {
    user: owner,
    method: 'PATCH',
    body: preferences,
  });
  expect(saved.status, await saved.clone().text()).toBe(200);
  expect(await saved.json()).toMatchObject(preferences);
  const another = await h.request('/calendar/availability', {
    user: account(),
  });
  expect((await another.json()).timezone).toBe('America/Los_Angeles');
  expect(
    (
      await h.request('/calendar/availability', {
        user: owner,
        method: 'PATCH',
        body: { ...preferences, days: [1, 1] },
      })
    ).status,
  ).toBe(400);
});

test('slot search sends only primary-calendar free/busy and returns no event details', async () => {
  const owner = account();
  const authorization = await startCalendar(owner);
  scopes = [...gmailScopes, calendarFreeBusyScope];
  await callback(owner, authorization.searchParams.get('state'));
  await h.request('/calendar/availability', {
    user: owner,
    method: 'PATCH',
    body: {
      timezone: 'America/Los_Angeles',
      days: [1],
      startTime: '09:00',
      endTime: '10:00',
      slotMinutes: 30,
    },
  });
  calendarResponse = (_user, init) => {
    expect(JSON.parse(init.body)).toMatchObject({
      items: [{ id: 'primary' }],
    });
    return json({
      calendars: {
        primary: {
          busy: [
            { start: '2026-11-16T17:00:00Z', end: '2026-11-16T17:30:00Z' },
          ],
        },
      },
    });
  };
  const response = await h.request('/calendar/slots', {
    user: owner,
    method: 'POST',
    body: { startDate: '2026-11-16', days: 1, durationMinutes: 30 },
  });
  expect(response.status, await response.clone().text()).toBe(200);
  const body = await response.json();
  expect(body).toMatchObject({
    timezone: 'America/Los_Angeles',
    slots: [
      {
        start: '2026-11-16T17:30:00.000Z',
        end: '2026-11-16T18:00:00.000Z',
      },
    ],
  });
  expect(JSON.stringify(body)).not.toMatch(/summary|description|attendee/i);
  const request = calls.find((call) => call.target.endsWith('/freeBusy'));
  expect(request.target).toBe(
    'https://www.googleapis.com/calendar/v3/freeBusy',
  );
  expect(new Headers(request.init.headers).get('Authorization')).toBe(
    `Bearer access:${owner}`,
  );
});

test('booking consent is incremental and does not silently grant event access', async () => {
  const owner = await connectCalendar(account());
  const url = await startCalendarBooking(owner);
  expect(url.searchParams.get('scope')?.split(' ')).toEqual([
    ...gmailScopes,
    calendarFreeBusyScope,
    calendarEventsOwnedScope,
  ]);
  expect(url.searchParams.get('include_granted_scopes')).toBe('true');
  expect(calendarEventRequests).toHaveLength(0);
  scopes = [...gmailScopes, calendarFreeBusyScope, calendarEventsOwnedScope];
  const response = await callback(owner, url.searchParams.get('state'));
  expect(response.headers.get('location')).toBe(
    'https://glyph.example/availability?calendarBooking=connected',
  );
  const status = await h.request('/calendar/availability', { user: owner });
  expect(await status.json()).toMatchObject({
    connected: true,
    calendarConnected: true,
    bookingConnected: true,
  });
});

test('first-time booking uses the displayed default hours without requiring a separate settings save', async () => {
  const owner = await connectCalendarBooking(account());
  const availability = await h.request('/calendar/availability', {
    user: owner,
  });
  expect(await availability.json()).toMatchObject({
    timezone: 'America/Los_Angeles',
    bookingConnected: true,
    startTime: '09:00',
    endTime: '17:00',
  });
  const search = await h.request('/calendar/slots', {
    user: owner,
    method: 'POST',
    body: { startDate: '2026-11-16', days: 1, durationMinutes: 30 },
  });
  expect(search.status).toBe(200);
  const { slots } = await search.json();
  expect(slots.length).toBeGreaterThan(0);
  const token = await createBookingOffer(owner, slots[0]);
  const preview = await h.request(`/public/calendar/bookings/${token}`);
  expect(await preview.json()).toMatchObject({
    timezone: 'America/Los_Angeles',
    state: 'open',
    slots: [slots[0]],
  });
  const schedules = await h.sql(
    'SELECT count(*)::int AS count FROM glyph_calendar_availability WHERE owner_id=$1',
    [owner],
  );
  expect(schedules.rows[0].count).toBe(0);
  expect(calendarEventRequests).toHaveLength(0);
});

test('booking confirmation emails address both participants, retain no plaintext and do not resend on replay', async () => {
  const booking = await confirmedBooking();
  const sendingOwners = [];
  mailboxResponse = (owner, target) => {
    if (target.includes('/messages/send')) sendingOwners.push(owner);
    return json({ id: 'confirmed-booking' });
  };
  const before = await h.sql(
    'SELECT * FROM glyph_calendar_confirmations WHERE offer_id=$1',
    [booking.id],
  );
  expect(before.rows[0].status).toBe('pending');
  expect(JSON.stringify(before.rows)).not.toContain('ada@guest.example');
  expect(JSON.stringify(before.rows)).not.toContain('Ada Guest');
  await Promise.all([
    drainCalendarConfirmations(booking.id),
    drainCalendarConfirmations(booking.id),
  ]);
  const sends = calls.filter(({ target }) => target.endsWith('/messages/send'));
  expect(sends).toHaveLength(1);
  expect(sendingOwners).toEqual([booking.owner]);
  const mime = Buffer.from(
    JSON.parse(sends[0].init.body).raw,
    'base64url',
  ).toString();
  const headers = mime.replace(/\r\n[ \t]+/g, ' ');
  const to = headers
    .match(/^To: (.*)$/m)[1]
    .trim()
    .split(',')
    .map((email) => email.trim())
    .sort();
  expect(to).toEqual(['ada@guest.example', accounts.get(booking.owner)].sort());
  const subject = mime.match(/Subject: =\?UTF-8\?B\?(.+)\?=/)[1];
  expect(Buffer.from(subject, 'base64').toString()).toBe(
    'Confirmed: Ada Guest - Frevana',
  );
  const after = await h.sql(
    'SELECT status, encrypted_payload FROM glyph_calendar_confirmations WHERE offer_id=$1',
    [booking.id],
  );
  expect(after.rows[0]).toEqual({ status: 'sent', encrypted_payload: '' });
  const repeated = await h.request(booking.resource, {
    method: 'POST',
    body: booking.input,
  });
  expect((await repeated.json()).confirmationStatus).toBe('sent');
  const receipt = await (await h.request(booking.resource)).json();
  expect(receipt).toMatchObject({
    state: 'booked',
    confirmationStatus: 'sent',
    slots: [],
  });
  expect(JSON.stringify(receipt)).not.toContain(booking.input.guestEmail);
  await drainCalendarConfirmations(booking.id);
  expect(
    calls.filter(({ target }) => target.endsWith('/messages/send')),
  ).toHaveLength(1);
});

test('a confirmed booking queues one encrypted Salesforce conversion without exposing guest data', async () => {
  const booking = await confirmedBooking();
  const rows = await h.sql(
    'SELECT status, encrypted_payload FROM glyph_calendar_salesforce_conversions WHERE offer_id=$1',
    [booking.id],
  );
  expect(rows.rows).toHaveLength(1);
  expect(rows.rows[0].status).toBe('queued');
  expect(rows.rows[0].encrypted_payload).not.toContain('ada@guest.example');
  expect(rows.rows[0].encrypted_payload).not.toContain('Ada Guest');
  const repeated = await h.request(booking.resource, {
    method: 'POST',
    body: booking.input,
  });
  expect(repeated.status).toBe(201);
  const duplicate = await h.sql(
    'SELECT count(*)::int AS count FROM glyph_calendar_salesforce_conversions WHERE offer_id=$1',
    [booking.id],
  );
  expect(duplicate.rows[0].count).toBe(1);
});

test('uncertain confirmation sends are reconciled by stable message ID instead of blindly retried', async () => {
  const booking = await confirmedBooking();
  mailboxResponse = (_owner, target) =>
    target.includes('/messages/send')
      ? json({ error: 'upstream failure' }, 503)
      : json({ messages: [] });
  await drainCalendarConfirmations(booking.id);
  const uncertain = await h.sql(
    'SELECT status FROM glyph_calendar_confirmations WHERE offer_id=$1',
    [booking.id],
  );
  expect(uncertain.rows[0].status).toBe('uncertain');
  await h.sql(
    'UPDATE glyph_calendar_confirmations SET updated_at=$1 WHERE offer_id=$2',
    [new Date(edge.now - 600_000), booking.id],
  );
  await drainCalendarConfirmations(booking.id);
  expect(
    calls.filter(({ target }) => target.endsWith('/messages/send')),
  ).toHaveLength(1);
  await h.sql(
    'UPDATE glyph_calendar_confirmations SET updated_at=$1 WHERE offer_id=$2',
    [new Date(edge.now - 600_000), booking.id],
  );
  mailboxResponse = () => json({ messages: [{ id: 'verified-confirmation' }] });
  await drainCalendarConfirmations(booking.id);
  expect(
    calls.filter(({ target }) => target.endsWith('/messages/send')),
  ).toHaveLength(1);
  const recovered = await h.sql(
    'SELECT status, gmail_id FROM glyph_calendar_confirmations WHERE offer_id=$1',
    [booking.id],
  );
  expect(recovered.rows[0]).toEqual({
    status: 'sent',
    gmail_id: 'verified-confirmation',
  });
  expect(
    calls.some(
      ({ target }) =>
        new URL(target).searchParams.get('q') ===
        `in:sent rfc822msgid:glyph-booking-${booking.id}@glyph.rocks`,
    ),
  ).toBe(true);
});

test('a changed organizer mailbox cannot send another mailbox’s booking confirmation', async () => {
  const booking = await confirmedBooking();
  await h.sql('UPDATE glyph_gmail_connections SET email=$1 WHERE owner_id=$2', [
    'different@example.invalid',
    booking.owner,
  ]);
  await drainCalendarConfirmations(booking.id);
  expect(
    calls.filter(({ target }) => target.endsWith('/messages/send')),
  ).toHaveLength(0);
  const retained = await h.sql(
    'SELECT status FROM glyph_calendar_confirmations WHERE offer_id=$1',
    [booking.id],
  );
  expect(retained.rows[0].status).toBe('pending');
});

test('confirmation storage rejects invented sent states and orphan bookings', async () => {
  const booking = await confirmedBooking();
  await expect(
    h.sql(
      'UPDATE glyph_calendar_confirmations SET status=$1 WHERE offer_id=$2',
      ['sent', booking.id],
    ),
  ).rejects.toMatchObject({ code: '23514' });
  await expect(
    h.sql(
      'INSERT INTO glyph_calendar_confirmations (offer_id, encrypted_payload) VALUES ($1,$2)',
      ['missing-offer', 'ciphertext'],
    ),
  ).rejects.toMatchObject({ code: '23503' });
});

test('confirmation encryption rejects payloads copied from another owner and booking', async () => {
  const first = await confirmedBooking();
  const second = await confirmedBooking();
  await h.sql(
    'UPDATE glyph_calendar_confirmations SET encrypted_payload=(SELECT encrypted_payload FROM glyph_calendar_confirmations WHERE offer_id=$1) WHERE offer_id=$2',
    [second.id, first.id],
  );
  await drainCalendarConfirmations(first.id);
  expect(
    calls.filter(({ target }) => target.endsWith('/messages/send')),
  ).toHaveLength(0);
});

test('public GET never creates an event; explicit confirmation creates one owner-bound invite', async () => {
  const owner = await connectCalendarBooking(account());
  await saveHoursForBooking(owner);
  const slot = bookingFixtureSlot();
  const token = await createBookingOffer(owner, slot);
  const resource = `/public/calendar/bookings/${token}`;
  const preview = await h.request(resource);
  expect(preview.status).toBe(200);
  const publicDetails = await preview.json();
  expect(publicDetails).toMatchObject({ state: 'open', slots: [slot] });
  expect(Object.keys(publicDetails).sort()).toEqual([
    'durationMinutes',
    'expiresAt',
    'slots',
    'state',
    'timezone',
  ]);
  expect(calendarEventRequests).toHaveLength(0);
  expect(preview.headers.get('cache-control')).toBe('no-store');
  expect(preview.headers.get('referrer-policy')).toBe('no-referrer');

  const confirm = () =>
    h.request(resource, {
      method: 'POST',
      body: {
        start: slot.start,
        guestName: 'Ada Guest',
        guestEmail: 'Ada@Guest.Example',
        confirm: true,
      },
    });
  const booked = await confirm();
  expect(booked.status, await booked.clone().text()).toBe(201);
  expect(await booked.json()).toMatchObject({ state: 'booked', ...slot });
  const call = calendarEventRequests.find((item) => item.method === 'POST');
  expect(
    calendarEventRequests.filter((item) => item.method === 'POST'),
  ).toHaveLength(1);
  expect(call.owner).toBe(owner);
  expect(call.target).toBe(
    'https://www.googleapis.com/calendar/v3/calendars/primary/events?sendUpdates=all',
  );
  expect(call.event).toMatchObject({
    id: expect.stringMatching(/^g[a-f0-9]{64}$/),
    summary: 'Ada Guest - Frevana',
    attendees: [{ email: 'ada@guest.example', displayName: 'Ada Guest' }],
    start: { dateTime: slot.start, timeZone: 'America/Los_Angeles' },
    end: { dateTime: slot.end, timeZone: 'America/Los_Angeles' },
  });
  const result = await h.sql(
    'SELECT * FROM glyph_calendar_booking_offers WHERE owner_id=$1',
    [owner],
  );
  const rows = result.rows;
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    state: 'booked',
    token_hash: hashOAuthValue(token),
    guest_email_hash: expect.stringMatching(/^[a-f0-9]{64}$/),
    google_event_id: call.event.id,
  });
  expect(JSON.stringify(rows)).not.toContain('ada@guest.example');
  expect(JSON.stringify(rows)).not.toContain('Ada Guest');
  expect(JSON.stringify(rows)).not.toContain(token);
  expect((await confirm()).status).toBe(201);
  expect(
    calendarEventRequests.filter((item) => item.method === 'POST'),
  ).toHaveLength(1);
  const repeated = await h.request(resource, {
    method: 'POST',
    body: {
      start: slot.start,
      guestName: 'Other Guest',
      guestEmail: 'other@example.invalid',
      confirm: true,
    },
  });
  expect(repeated.status).toBe(410);
});

test('booking offer endpoint rejects invalid durations and slot order before storage', async () => {
  const owner = await connectCalendarBooking(account());
  const slot = bookingFixtureSlot();
  const invalidCases = [
    {
      durationMinutes: 17,
      slots: [slot],
    },
    {
      durationMinutes: 30,
      slots: [
        slot,
        {
          start: '2026-11-16T17:15:00.000Z',
          end: '2026-11-16T17:45:00.000Z',
        },
      ],
    },
    {
      durationMinutes: 30,
      slots: [
        {
          start: '2026-11-16T18:00:00.000Z',
          end: '2026-11-16T18:30:00.000Z',
        },
        slot,
      ],
    },
  ];
  for (const invalid of invalidCases) {
    const response = await h.request('/calendar/booking-offers', {
      user: owner,
      method: 'POST',
      body: {
        startDate: '2026-11-16',
        days: 1,
        ...invalid,
      },
    });
    expect(response.status).toBe(400);
  }
  expect(
    (
      await h.sql(
        'SELECT id FROM glyph_calendar_booking_offers WHERE owner_id=$1',
        [owner],
      )
    ).rows,
  ).toEqual([]);
  expect(
    calendarEventRequests.filter((item) => item.method === 'POST'),
  ).toHaveLength(0);
});

test('equivalent timestamp offsets cannot create duplicate choices in one offer', async () => {
  const owner = await connectCalendarBooking(account());
  const slot = bookingFixtureSlot();
  const response = await h.request('/calendar/booking-offers', {
    user: owner,
    method: 'POST',
    body: {
      startDate: '2026-11-16',
      days: 1,
      durationMinutes: 30,
      slots: [
        slot,
        {
          start: '2026-11-16T09:00:00-08:00',
          end: '2026-11-16T09:30:00-08:00',
        },
      ],
    },
  });
  expect(response.status).toBe(400);
  expect(
    (
      await h.sql(
        'SELECT id FROM glyph_calendar_booking_offers WHERE owner_id=$1',
        [owner],
      )
    ).rows,
  ).toEqual([]);
  expect(calendarEventRequests).toHaveLength(0);
});

test('one owner has a bounded number of active offers without consuming another owner limit', async () => {
  const owner = await connectCalendarBooking(account());
  await saveHoursForBooking(owner);
  const slot = bookingFixtureSlot();
  const tokens = [];
  for (let index = 0; index < 20; index += 1)
    tokens.push(await createBookingOffer(owner, slot));
  expect(new Set(tokens).size).toBe(20);
  const overLimit = await h.request('/calendar/booking-offers', {
    user: owner,
    method: 'POST',
    body: {
      startDate: '2026-11-16',
      days: 1,
      durationMinutes: 30,
      slots: [slot],
    },
  });
  expect(overLimit.status).toBe(429);
  const otherOwner = await connectCalendarBooking(account());
  await saveHoursForBooking(otherOwner);
  expect(await createBookingOffer(otherOwner, slot)).toMatch(
    /^[A-Za-z0-9_-]{43}$/,
  );
});

test('cross-site and unconfirmed requests, unknown tokens and stale slots cannot create Calendar events', async () => {
  const owner = await connectCalendarBooking(account());
  await saveHoursForBooking(owner);
  const slot = bookingFixtureSlot();
  const token = await createBookingOffer(owner, slot);
  const resource = `/public/calendar/bookings/${token}`;
  const crossSite = await h.request(resource, {
    method: 'POST',
    headers: { origin: 'https://evil.example' },
    body: {
      start: slot.start,
      guestName: 'Guest',
      guestEmail: 'guest@example.invalid',
      confirm: true,
    },
  });
  expect(crossSite.status).toBe(403);
  const noOrigin = await h.request(resource, {
    method: 'POST',
    headers: { origin: '' },
    body: {
      start: slot.start,
      guestName: 'Guest',
      guestEmail: 'guest@example.invalid',
      confirm: true,
    },
  });
  expect(noOrigin.status).toBe(403);
  const unconfirmed = await h.request(resource, {
    method: 'POST',
    body: {
      start: slot.start,
      guestName: '<img src=x>',
      guestEmail: 'not-an-email',
      confirm: false,
    },
  });
  expect(unconfirmed.status).toBe(400);
  expect(
    (await h.request(`/public/calendar/bookings/${'B'.repeat(43)}`)).status,
  ).toBe(404);
  expect(calendarEventRequests).toHaveLength(0);

  calendarResponse = () =>
    json({
      calendars: {
        primary: { busy: [{ start: slot.start, end: slot.end }] },
      },
    });
  const stale = await h.request(resource, {
    method: 'POST',
    body: {
      start: slot.start,
      guestName: 'Guest',
      guestEmail: 'guest@example.invalid',
      confirm: true,
    },
  });
  expect(stale.status).toBe(409);
  expect(
    calendarEventRequests.filter((item) => item.method === 'POST'),
  ).toHaveLength(0);
});

test('Google booking quota failures keep the offer retryable and hide provider details', async () => {
  const owner = await connectCalendarBooking(account());
  await saveHoursForBooking(owner);
  const slot = bookingFixtureSlot();
  const token = await createBookingOffer(owner, slot);
  calendarEventResponse = () =>
    json(
      {
        error: {
          message: 'private owner and provider details',
          errors: [{ reason: 'rateLimitExceeded' }],
        },
      },
      403,
    );
  const response = await h.request(`/public/calendar/bookings/${token}`, {
    method: 'POST',
    body: {
      start: slot.start,
      guestName: 'Guest',
      guestEmail: 'guest@example.invalid',
      confirm: true,
    },
  });
  expect(response.status).toBe(429);
  expect(await response.text()).not.toContain('private owner');
  expect(
    (
      await h.sql(
        'SELECT state FROM glyph_calendar_booking_offers WHERE token_hash=$1',
        [hashOAuthValue(token)],
      )
    ).rows,
  ).toEqual([{ state: 'open' }]);
});

test('one owner cannot concurrently book duplicate or overlapping offers', async () => {
  const owner = await connectCalendarBooking(account());
  await saveHoursForBooking(owner);
  const slot = bookingFixtureSlot();
  const firstToken = await createBookingOffer(owner, slot);
  const secondToken = await createBookingOffer(owner, slot);
  const confirm = (token, guestEmail) =>
    h.request(`/public/calendar/bookings/${token}`, {
      method: 'POST',
      body: {
        start: slot.start,
        guestName: 'Guest',
        guestEmail,
        confirm: true,
      },
    });
  const results = await Promise.all([
    confirm(firstToken, 'first@example.invalid'),
    confirm(secondToken, 'second@example.invalid'),
  ]);
  expect(results.map((response) => response.status).sort()).toEqual([201, 409]);
  expect(
    calendarEventRequests.filter((item) => item.method === 'POST'),
  ).toHaveLength(1);
});

test('concurrent confirmation retries for one guest create exactly one event', async () => {
  const owner = await connectCalendarBooking(account());
  await saveHoursForBooking(owner);
  const slot = bookingFixtureSlot();
  const token = await createBookingOffer(owner, slot);
  const confirm = () =>
    h.request(`/public/calendar/bookings/${token}`, {
      method: 'POST',
      body: {
        start: slot.start,
        guestName: 'Guest',
        guestEmail: 'guest@example.invalid',
        confirm: true,
      },
    });
  const results = await Promise.all([confirm(), confirm()]);
  expect(results.map((response) => response.status)).toEqual([201, 201]);
  expect(
    calendarEventRequests.filter((item) => item.method === 'POST'),
  ).toHaveLength(1);
});

test('an uncertain event insert can be retried without duplicating an invitation', async () => {
  const owner = await connectCalendarBooking(account());
  await saveHoursForBooking(owner);
  const slot = bookingFixtureSlot();
  const token = await createBookingOffer(owner, slot);
  let firstAttempt = true;
  calendarEventResponse = () => {
    if (firstAttempt) {
      firstAttempt = false;
      calendarResponse = () =>
        json({
          calendars: {
            primary: { busy: [{ start: slot.start, end: slot.end }] },
          },
        });
      return json({ error: { message: 'private provider data' } }, 503);
    }
    return json({}, 409);
  };
  const confirm = () =>
    h.request(`/public/calendar/bookings/${token}`, {
      method: 'POST',
      body: {
        start: slot.start,
        guestName: 'Guest',
        guestEmail: 'guest@example.invalid',
        confirm: true,
      },
    });
  const uncertain = await confirm();
  expect(uncertain.status).toBe(502);
  expect(await uncertain.text()).not.toContain('private provider');
  expect((await confirm()).status).toBe(201);
  expect(
    calendarEventRequests.filter((item) => item.method === 'POST'),
  ).toHaveLength(1);
  expect(
    calendarEventRequests.filter((item) => item.method === 'GET'),
  ).toHaveLength(1);
});

test('expired booking links cannot reveal open times or create an event', async () => {
  const owner = await connectCalendarBooking(account());
  await saveHoursForBooking(owner);
  const slot = bookingFixtureSlot();
  const token = await createBookingOffer(owner, slot);
  await h.sql(
    "UPDATE glyph_calendar_booking_offers SET created_at=to_timestamp($1 / 1000.0) - INTERVAL '32 days', expires_at=to_timestamp($1 / 1000.0) - INTERVAL '1 second' WHERE token_hash=$2",
    [edge.now, hashOAuthValue(token)],
  );
  const resource = `/public/calendar/bookings/${token}`;
  expect((await h.request(resource)).status).toBe(410);
  const response = await h.request(resource, {
    method: 'POST',
    body: {
      start: slot.start,
      guestName: 'Guest',
      guestEmail: 'guest@example.invalid',
      confirm: true,
    },
  });
  expect(response.status).toBe(410);
  expect(calendarEventRequests).toHaveLength(0);
});

test('an uncertain Google 409 is reconciled by exact event lookup, never a second insert', async () => {
  const owner = await connectCalendarBooking(account());
  const { calendarEventIdempotently } =
    await import('../../artifacts/api-server/src/lib/calendar-booking.ts');
  const slot = bookingFixtureSlot();
  const payload = (id, email) => ({
    id,
    summary: 'Meeting',
    attendees: [{ email }],
    start: { dateTime: slot.start, timeZone: 'America/Los_Angeles' },
    end: { dateTime: slot.end, timeZone: 'America/Los_Angeles' },
  });
  let mismatchExisting = false;
  calendarEventResponse = (_owner, _url, _init, event) => {
    if (mismatchExisting)
      calendarEvents.set(event.id, {
        ...event,
        attendees: [{ email: 'different@example.invalid' }],
      });
    return json({}, 409);
  };
  const matchingId = `g${'a'.repeat(64)}`;
  await expect(
    calendarEventIdempotently(
      owner,
      matchingId,
      payload(matchingId, 'guest@example.invalid'),
    ),
  ).resolves.toBe(matchingId);
  mismatchExisting = true;
  const mismatchedId = `g${'b'.repeat(64)}`;
  await expect(
    calendarEventIdempotently(
      owner,
      mismatchedId,
      payload(mismatchedId, 'guest@example.invalid'),
    ),
  ).rejects.toMatchObject({ status: 409 });
  expect(
    calendarEventRequests.filter((item) => item.method === 'POST'),
  ).toHaveLength(2);
  expect(
    calendarEventRequests.filter((item) => item.method === 'GET'),
  ).toHaveLength(2);
});

for (const scenario of ['offset', 'cancelled', 'malformed']) {
  test(`event recovery validates Google ${scenario} details before claiming a booking`, async () => {
    const owner = await connectCalendarBooking(account());
    const { calendarEventIdempotently } =
      await import('../../artifacts/api-server/src/lib/calendar-booking.ts');
    const id = `g${'c'.repeat(64)}`;
    const slot = bookingFixtureSlot();
    const payload = {
      id,
      summary: 'Meeting',
      description: 'Fixture meeting',
      attendees: [{ email: 'guest@example.invalid', displayName: 'Guest' }],
      start: { dateTime: slot.start, timeZone: 'America/Los_Angeles' },
      end: { dateTime: slot.end, timeZone: 'America/Los_Angeles' },
    };
    calendarEventResponse = () => {
      calendarEvents.set(
        id,
        scenario === 'offset'
          ? {
              ...payload,
              start: { dateTime: '2026-11-16T09:00:00-08:00' },
              end: { dateTime: '2026-11-16T09:30:00-08:00' },
            }
          : scenario === 'cancelled'
            ? { ...payload, status: 'cancelled' }
            : { ...payload, attendees: { unexpected: true } },
      );
      return json({}, 409);
    };
    const result = calendarEventIdempotently(owner, id, payload);
    if (scenario === 'offset') await expect(result).resolves.toBe(id);
    else await expect(result).rejects.toMatchObject({ status: 409 });
  });
}

test('the database rejects a booked offer without a durable booking result', async () => {
  const owner = await connectCalendarBooking(account());
  await saveHoursForBooking(owner);
  const token = await createBookingOffer(owner, bookingFixtureSlot());
  await expect(
    h.sql(
      "UPDATE glyph_calendar_booking_offers SET state='booked' WHERE token_hash=$1",
      [hashOAuthValue(token)],
    ),
  ).rejects.toMatchObject({ code: '23514' });
  const details = await h.request(`/public/calendar/bookings/${token}`);
  expect((await details.json()).state).toBe('open');
  expect(calendarEventRequests).toHaveLength(0);
});

test('states expire, denied grants are single-use, and partial scopes or a mismatched email never connect', async () => {
  const owner = account();
  const expired = await start(owner);
  edge.now += 10 * 60_000 + 1;
  expect(
    (await callback(owner, expired.searchParams.get('state'))).headers.get(
      'location',
    ),
  ).toContain('gmail=failed');
  const denied = await start(owner);
  expect(
    (
      await callback(owner, denied.searchParams.get('state'), {
        query: { error: 'access_denied' },
      })
    ).headers.get('location'),
  ).toContain('gmail=denied');
  scopes = [gmailScopes[1]];
  const partial = await start(owner);
  expect(
    (await callback(owner, partial.searchParams.get('state'))).headers.get(
      'location',
    ),
  ).toContain('gmail=failed');
  scopes = gmailScopes;
  edge.getUser.mockResolvedValue({ emailAddresses: [] });
  const mismatch = await start(owner);
  expect(
    (await callback(owner, mismatch.searchParams.get('state'))).headers.get(
      'location',
    ),
  ).toContain('gmail=failed');
  expect(
    (
      await h.sql(
        'SELECT owner_id FROM glyph_gmail_connections WHERE owner_id=$1',
        [owner],
      )
    ).rows,
  ).toHaveLength(0);
});

test('tokens are encrypted at rest and authenticated to their owner; status never exposes credentials', async () => {
  const owner = await connect(account());
  const retained = await h.sql(
    'SELECT encrypted_verifier, expires_at, claimed_at FROM glyph_gmail_oauth_states WHERE owner_id=$1',
    [owner],
  );
  expect(retained.rows).toHaveLength(1);
  expect(retained.rows[0].encrypted_verifier).toBe('');
  expect(new Date(retained.rows[0].expires_at).getTime()).toBe(0);
  expect(retained.rows[0].claimed_at).not.toBeNull();
  const other = account();
  const [{ encrypted_tokens: encrypted }] = (
    await h.sql(
      'SELECT encrypted_tokens FROM glyph_gmail_connections WHERE owner_id=$1',
      [owner],
    )
  ).rows;
  expect(encrypted).not.toContain('access:');
  expect(encrypted).not.toContain('refresh:');
  const { openGmailSecret } =
    await import('../../artifacts/api-server/src/lib/gmail-oauth-config.ts');
  expect(JSON.parse(openGmailSecret(encrypted, owner)).refreshToken).toBe(
    `refresh:${owner}`,
  );
  expect(() => openGmailSecret(encrypted, other)).toThrow('cannot be read');
  const status = await h.request('/gmail/authorization', { user: owner });
  const text = await status.text();
  expect(JSON.parse(text)).toMatchObject({
    connected: true,
    email: accounts.get(owner),
    kind: 'personal',
  });
  expect(text).not.toMatch(/accessToken|refreshToken|encrypted|secret/i);
  const foreign = await h.request('/gmail/authorization', { user: other });
  expect(await foreign.text()).not.toContain(accounts.get(owner));
});

test('two owners send using only their own Gmail token and sender address', async () => {
  const owners = [await connect(account()), await connect(account())];
  const raws = new Map();
  mailboxResponse = (owner, url, init) => {
    expect(url).toContain('/messages/send');
    raws.set(
      owner,
      Buffer.from(JSON.parse(init.body).raw, 'base64url').toString(),
    );
    return json({ id: `gmail-sent-${owner}` });
  };
  edge.proxy.mockClear();
  for (const owner of owners) {
    const message = await messageFixture(h.sql, {
      ownerId: owner,
      status: 'draft',
    });
    const response = await h.request(`/messages/${message.id}/send`, {
      user: owner,
      method: 'POST',
    });
    expect(response.status, await response.clone().text()).toBe(200);
  }
  for (const owner of owners) {
    expect(raws.get(owner)).toContain(`From: ${accounts.get(owner)}`);
    expect(raws.get(owner)).not.toContain(
      accounts.get(owners.find((id) => id !== owner)),
    );
  }
  expect(edge.proxy).not.toHaveBeenCalled();
});

test('extension preparation rejects another Gmail From account and cannot access another owner message', async () => {
  const owner = await connect(account());
  const other = await connect(account());
  const body = {
    composeKey: 'oauth-compose-isolation',
    senderEmail: accounts.get(other),
    recipientEmail: 'recipient@example.invalid',
    recipientName: '',
    subject: 'Personal Gmail',
    body: 'Tracked',
    urls: [],
    trackOpens: true,
    trackClicks: false,
  };
  expect(
    (await h.request('/native/prepare', { user: owner, method: 'POST', body }))
      .status,
  ).toBe(403);
  body.senderEmail = accounts.get(owner);
  const response = await h.request('/native/prepare', {
    user: owner,
    method: 'POST',
    body,
  });
  expect(response.status, await response.clone().text()).toBe(200);
  const foreign = await messageFixture(h.sql, {
    ownerId: other,
    status: 'draft',
  });
  expect(
    (
      await h.request(`/messages/${foreign.id}/send`, {
        user: owner,
        method: 'POST',
      })
    ).status,
  ).toBe(404);
});

test('healthy Gmail reads avoid locking transactions while writes retain their existing path', async () => {
  const owner = await connect(account());
  const { db } = await import('@workspace/db');
  const { userGmailRequest } =
    await import('../../artifacts/api-server/src/lib/gmail.ts');
  const transaction = vi.spyOn(db, 'transaction');
  const before = calls.length;
  try {
    for (let index = 0; index < 10; index++)
      expect((await userGmailRequest(owner, '/messages')).status).toBe(200);
    expect(transaction).not.toHaveBeenCalled();
    expect(calls.slice(before)).toHaveLength(10);
    expect(
      calls.slice(before).every((call) => call.target.endsWith('/messages')),
    ).toBe(true);
    await userGmailRequest(owner, '/messages/send', {
      method: 'POST',
      body: '{}',
    });
    expect(transaction).toHaveBeenCalledTimes(1);
  } finally {
    transaction.mockRestore();
  }
});

test('read fast path rechecks disconnection and generation without serving a cached credential', async () => {
  const owner = await connect(account());
  const { personalGmailRequest } =
    await import('../../artifacts/api-server/src/lib/gmail-oauth-transport.ts');
  const old = (
    await h.sql(
      'SELECT generation FROM glyph_gmail_connections WHERE owner_id=$1',
      [owner],
    )
  ).rows[0].generation;
  expect((await personalGmailRequest(owner, old, '/messages')).status).toBe(
    200,
  );
  await connect(owner);
  const before = calls.length;
  await expect(personalGmailRequest(owner, old, '/messages')).rejects.toThrow(
    'disconnected or changed',
  );
  expect(calls).toHaveLength(before);
  await h.sql(
    'UPDATE glyph_gmail_connections SET encrypted_tokens=NULL WHERE owner_id=$1',
    [owner],
  );
  const { userGmailRequest } =
    await import('../../artifacts/api-server/src/lib/gmail.ts');
  await expect(userGmailRequest(owner, '/messages')).rejects.toThrow(
    'unavailable',
  );
  expect(calls).toHaveLength(before);
});

test('token refresh is serialized, reconnect preserves reply identity, and revoked grants never fall back', async () => {
  const owner = await connect(account());
  const { userGmailRequest } =
    await import('../../artifacts/api-server/src/lib/gmail.ts');
  edge.now += 3_600_000;
  const count = () =>
    calls.filter((call) => call.target.endsWith('/token')).length;
  const before = count();
  await Promise.all([
    userGmailRequest(owner, '/messages'),
    userGmailRequest(owner, '/messages'),
  ]);
  expect(count() - before).toBe(1);
  const old = (
    await h.sql(
      'SELECT generation, reply_identity FROM glyph_gmail_connections WHERE owner_id=$1',
      [owner],
    )
  ).rows[0];
  await connect(owner);
  const next = (
    await h.sql(
      'SELECT generation, reply_identity FROM glyph_gmail_connections WHERE owner_id=$1',
      [owner],
    )
  ).rows[0];
  expect(next.generation).not.toBe(old.generation);
  expect(next.reply_identity).toBe(old.reply_identity);
  edge.now += 3_600_000;
  refreshStatus = 400;
  await expect(userGmailRequest(owner, '/messages')).rejects.toThrow('revoked');
  expect(
    (
      await h.sql(
        'SELECT encrypted_tokens FROM glyph_gmail_connections WHERE owner_id=$1',
        [owner],
      )
    ).rows[0].encrypted_tokens,
  ).toBeNull();
  edge.proxy.mockClear();
  await expect(userGmailRequest(owner, '/messages')).rejects.toThrow(
    'unavailable',
  );
  expect(edge.proxy).not.toHaveBeenCalled();
});

test('disconnect is owner-scoped, clears pending callbacks, preserves records and reports revocation failure honestly', async () => {
  const owner = await connect(account());
  const other = await connect(account());
  const message = await messageFixture(h.sql, { ownerId: owner });
  const pending = await start(owner);
  revokeStatus = 503;
  const response = await h.request('/gmail/authorization', {
    user: owner,
    method: 'DELETE',
  });
  expect(await response.json()).toEqual({
    disconnected: true,
    revocationConfirmed: false,
  });
  expect(
    (await h.sql('SELECT id FROM glyph_messages WHERE id=$1', [message.id]))
      .rows,
  ).toHaveLength(1);
  expect(
    (
      await h
        .request('/gmail/authorization', { user: other })
        .then((r) => r.json())
    ).connected,
  ).toBe(true);
  expect(
    (await callback(owner, pending.searchParams.get('state'))).headers.get(
      'location',
    ),
  ).toContain('gmail=failed');
  expect(
    (
      await h
        .request('/gmail/authorization', { user: owner })
        .then((r) => r.json())
    ).connected,
  ).toBe(false);
});

test('a personal mailbox binding cannot be switched by reconnecting with another verified address', async () => {
  const owner = await connect(account());
  const original = accounts.get(owner);
  accounts.set(owner, `changed-${owner}@example.invalid`);
  const url = await start(owner);
  expect(
    (await callback(owner, url.searchParams.get('state'))).headers.get(
      'location',
    ),
  ).toContain('gmail=failed');
  expect(
    (
      await h.sql(
        'SELECT email FROM glyph_gmail_connections WHERE owner_id=$1',
        [owner],
      )
    ).rows[0].email,
  ).toBe(original);
});

test('read throttling is mailbox-scoped and writes are not retried after rejection or transport loss', async () => {
  const owner = await connect(account());
  const other = await connect(account());
  const { userGmailRequest } =
    await import('../../artifacts/api-server/src/lib/gmail.ts');
  mailboxResponse = (id) =>
    id === owner ? json({}, 429, { 'Retry-After': '120' }) : json({});
  await expect(userGmailRequest(owner, '/messages')).rejects.toThrow(
    'rate-limited',
  );
  expect((await userGmailRequest(other, '/messages')).ok).toBe(true);
  const before = calls.length;
  expect(
    (
      await userGmailRequest(owner, '/messages/send', {
        method: 'POST',
        body: '{}',
      })
    ).status,
  ).toBe(429);
  expect(calls.length - before).toBe(1);
  mailboxResponse = () => {
    throw new Error('transport loss');
  };
  const beforeLoss = calls.length;
  await expect(
    userGmailRequest(other, '/messages/send', { method: 'POST', body: '{}' }),
  ).rejects.toThrow('temporarily unavailable');
  expect(calls.length - beforeLoss).toBe(1);
});

test.each(['headers', 'body'])(
  'native scan cancellation reaches personal Google response %s without confirming or revoking',
  async (phase) => {
    const owner = await connect(account());
    const draft = await messageFixture(h.sql, {
      ownerId: owner,
      source: 'gmail',
      status: 'draft',
    });
    const started = Promise.withResolvers();
    const controller = new AbortController();
    const timeout = AbortSignal.timeout.bind(AbortSignal);
    const timeoutSpy = vi
      .spyOn(AbortSignal, 'timeout')
      .mockImplementation((ms) =>
        ms === 2_000 ? controller.signal : timeout(ms),
      );
    let reads = 0;
    mailboxResponse = (_owner, _target, init) => {
      reads++;
      started.resolve(init.signal);
      if (phase === 'headers')
        return new Promise((_resolve, reject) => {
          init.signal.addEventListener(
            'abort',
            () => reject(init.signal.reason),
            { once: true },
          );
        });
      return new Response(
        new ReadableStream({
          start(stream) {
            init.signal.addEventListener(
              'abort',
              () => stream.error(init.signal.reason),
              { once: true },
            );
          },
        }),
        { headers: { 'content-type': 'application/json' } },
      );
    };
    try {
      const { syncNative } =
        await import('../../artifacts/api-server/src/lib/gmail-native.ts');
      const failed = expect(syncNative(owner)).rejects.toThrow();
      const signal = await started.promise;
      expect(signal.aborted).toBe(false);
      controller.abort(new DOMException('Read timed out', 'TimeoutError'));
      await failed;
      expect(signal.aborted).toBe(true);
      expect(reads).toBe(1);
      expect(
        (
          await h.sql('SELECT status FROM glyph_messages WHERE id=$1', [
            draft.id,
          ])
        ).rows[0].status,
      ).toBe('draft');
      expect(
        (
          await h.sql(
            'SELECT encrypted_tokens IS NOT NULL AS connected FROM glyph_gmail_connections WHERE owner_id=$1',
            [owner],
          )
        ).rows[0].connected,
      ).toBe(true);
      timeoutSpy.mockRestore();
      mailboxResponse = () => json({ messages: [] });
      // Failed native scans are not cached; retry can run immediately.
      expect(await syncNative(owner)).toEqual({ confirmed: 0, pending: 1 });
    } finally {
      timeoutSpy.mockRestore();
    }
  },
);

test('cancelled personal reply searches return partial checks and allow later recovery', async () => {
  const owner = await connect(account());
  await messageFixture(h.sql, { ownerId: owner, source: 'web' });
  const { syncReplies } =
    await import('../../artifacts/api-server/src/lib/gmail-replies.ts');
  const controller = new AbortController();
  const timeout = AbortSignal.timeout.bind(AbortSignal);
  const timeoutSpy = vi
    .spyOn(AbortSignal, 'timeout')
    .mockImplementation((ms) =>
      ms === 2_000 ? controller.signal : timeout(ms),
    );
  mailboxResponse = (_owner, _target, init) => {
    controller.abort(new DOMException('Read timed out', 'TimeoutError'));
    init.signal.throwIfAborted();
  };
  try {
    expect(await syncReplies(owner)).toMatchObject({
      repliesDetected: 0,
      replyCheckPartial: true,
      replyCheckError: expect.stringContaining('temporarily unavailable'),
    });
    timeoutSpy.mockRestore();
    edge.now += 26_000;
    mailboxResponse = () => json({ messages: [] });
    expect(await syncReplies(owner)).toEqual({
      repliesDetected: 0,
      replyCheckPartial: false,
      replyCheckError: null,
    });
  } finally {
    timeoutSpy.mockRestore();
  }
});

test('personal sync read deadlines cancel queued calls without waiting for an active read', async () => {
  const owner = await connect(account());
  const { userGmailRequest } =
    await import('../../artifacts/api-server/src/lib/gmail.ts');
  const active = Promise.withResolvers();
  const started = Promise.withResolvers();
  const queued = Promise.withResolvers();
  const controller = new AbortController();
  let reads = 0;
  mailboxResponse = () => {
    reads++;
    started.resolve();
    return active.promise;
  };
  const first = userGmailRequest(owner, '/messages');
  await started.promise;
  const timeout = AbortSignal.timeout.bind(AbortSignal);
  const timeoutSpy = vi
    .spyOn(AbortSignal, 'timeout')
    .mockImplementation((ms) => {
      if (ms !== 2_000) return timeout(ms);
      queued.resolve();
      return controller.signal;
    });
  try {
    const cancelled = expect(
      userGmailRequest(owner, '/messages', {}, undefined, 2_000),
    ).rejects.toThrow('Read timed out');
    await queued.promise;
    // Allow the caller to enter the read gate, but leave the active read open.
    await new Promise((resolve) => setImmediate(resolve));
    controller.abort(new DOMException('Read timed out', 'TimeoutError'));
    await cancelled;
    expect(reads).toBe(1);
    expect(
      (
        await h.sql(
          'SELECT encrypted_tokens IS NOT NULL AS connected FROM glyph_gmail_connections WHERE owner_id=$1',
          [owner],
        )
      ).rows[0].connected,
    ).toBe(true);
  } finally {
    timeoutSpy.mockRestore();
    active.resolve(json({ messages: [] }));
    await first;
  }
  mailboxResponse = () => {
    reads++;
    return json({ messages: [] });
  };
  expect((await userGmailRequest(owner, '/messages')).ok).toBe(true);
  expect(reads).toBe(2);
});

test('personal Gmail shorter read timeouts never apply to sends and sends are not retried', async () => {
  const owner = await connect(account());
  const { userGmailRequest } =
    await import('../../artifacts/api-server/src/lib/gmail.ts');
  const timeoutSpy = vi.spyOn(AbortSignal, 'timeout');
  let sends = 0;
  mailboxResponse = (_owner, _target, init) => {
    sends++;
    expect(init.method).toBe('POST');
    throw new Error('Synthetic send transport failure');
  };
  try {
    await expect(
      userGmailRequest(
        owner,
        '/messages/send',
        { method: 'POST', body: '{}' },
        undefined,
        2_000,
      ),
    ).rejects.toThrow('temporarily unavailable');
    expect(sends).toBe(1);
    expect(timeoutSpy.mock.calls.map(([ms]) => ms)).toEqual([10_000]);
  } finally {
    timeoutSpy.mockRestore();
  }
});

test('Sent and reply scans use the owner mailbox even when Google message IDs overlap', async () => {
  const owners = [await connect(account()), await connect(account())];
  const originals = new Map();
  const drafts = new Map();
  for (const owner of owners) {
    const draft = await messageFixture(h.sql, {
      ownerId: owner,
      source: 'gmail',
      status: 'draft',
    });
    const original = await messageFixture(h.sql, {
      ownerId: owner,
      source: 'web',
    });
    await h.sql('UPDATE glyph_messages SET sent_at=created_at WHERE id=$1', [
      original.id,
    ]);
    const created = (
      await h.sql('SELECT created_at FROM glyph_messages WHERE id=$1', [
        draft.id,
      ])
    ).rows[0].created_at;
    drafts.set(owner, { ...draft, created });
    originals.set(owner, original);
  }
  mailboxResponse = (owner, target) => {
    const url = new URL(target);
    const draft = drafts.get(owner);
    const original = originals.get(owner);
    if (
      url.searchParams.get('format') === 'full' &&
      url.pathname.endsWith('/overlapping-sent-id')
    )
      return json({
        id: 'overlapping-sent-id',
        internalDate: String(draft.created.getTime() + 1000),
        payload: {
          mimeType: 'text/html',
          body: {
            data: Buffer.from(
              `<img src="https://glyph.example/gmail?glyph=${draft.token}">`,
            ).toString('base64url'),
          },
          headers: [
            { name: 'From', value: accounts.get(owner) },
            { name: 'To', value: 'recipient@example.invalid' },
            { name: 'Message-ID', value: `<sent-${owner}@example.invalid>` },
          ],
        },
      });
    if (url.pathname.endsWith('/overlapping-reply-id'))
      return json({
        id: 'overlapping-reply-id',
        internalDate: String(draft.created.getTime() + 2000),
        labelIds: ['INBOX'],
        payload: {
          headers: [
            { name: 'From', value: 'recipient@example.invalid' },
            { name: 'To', value: accounts.get(owner) },
            { name: 'Message-ID', value: '<reply@example.invalid>' },
            { name: 'In-Reply-To', value: `<${original.id}@example.invalid>` },
          ],
        },
      });
    return json({
      messages: [
        {
          id: url.searchParams.get('q').startsWith('in:sent')
            ? 'overlapping-sent-id'
            : 'overlapping-reply-id',
        },
      ],
    });
  };
  const { syncNative } =
    await import('../../artifacts/api-server/src/lib/gmail-native.ts');
  const { syncReplies } =
    await import('../../artifacts/api-server/src/lib/gmail-replies.ts');
  for (const owner of owners) {
    expect((await syncNative(owner)).confirmed).toBe(1);
    expect((await syncReplies(owner)).repliesDetected).toBe(1);
  }
  for (const owner of owners) {
    const replies = await h.sql(
      "SELECT e.message_id FROM glyph_events e JOIN glyph_messages m ON m.id=e.message_id WHERE m.owner_id=$1 AND e.type='reply'",
      [owner],
    );
    expect(replies.rows.map((row) => row.message_id)).toEqual([
      originals.get(owner).id,
    ]);
    const thread = await h.request(
      `/messages/${originals.get(owner).id}/conversation/0`,
      { user: owner },
    );
    const correspondence = await thread.json();
    expect(correspondence.items).toHaveLength(2);
    expect(
      correspondence.items.every(
        (m) => m.conversationId === correspondence.items[0].conversationId,
      ),
    ).toBe(true);
  }
});

test('disconnect invalidates an already claimed callback before it can save a replacement grant', async () => {
  const owner = await connect(account());
  const url = await start(owner);
  const arrived = Promise.withResolvers();
  const resume = Promise.withResolvers();
  tokenHook = async () => {
    arrived.resolve();
    await resume.promise;
  };
  const pending = callback(owner, url.searchParams.get('state'));
  await arrived.promise;
  expect(
    (await h.request('/gmail/authorization', { user: owner, method: 'DELETE' }))
      .status,
  ).toBe(200);
  resume.resolve();
  expect((await pending).headers.get('location')).toContain('gmail=failed');
  expect(
    (
      await h.sql(
        'SELECT encrypted_tokens FROM glyph_gmail_connections WHERE owner_id=$1',
        [owner],
      )
    ).rows[0].encrypted_tokens,
  ).toBeNull();
});

test('Google 401 disables the personal grant without retry or shared-connector fallback', async () => {
  const owner = await connect(account());
  mailboxResponse = () => json({}, 401);
  const { userGmailRequest } =
    await import('../../artifacts/api-server/src/lib/gmail.ts');
  const before = calls.length;
  expect(
    (await userGmailRequest(owner, '/messages/send', { method: 'POST' }))
      .status,
  ).toBe(401);
  expect(calls.length - before).toBe(1);
  edge.proxy.mockClear();
  await expect(userGmailRequest(owner, '/messages')).rejects.toThrow(
    'unavailable',
  );
  expect(edge.proxy).not.toHaveBeenCalled();
});

test('the existing owner migrates without changing legacy reply fingerprints', async () => {
  const owner = account();
  accounts.set(owner, 'sender@example.invalid');
  await messageFixture(h.sql, { ownerId: owner });
  await connect(owner);
  expect(
    (
      await h.sql(
        'SELECT reply_identity FROM glyph_gmail_connections WHERE owner_id=$1',
        [owner],
      )
    ).rows[0].reply_identity,
  ).toBe('gmail-connection-fixture:sender@example.invalid');
});
