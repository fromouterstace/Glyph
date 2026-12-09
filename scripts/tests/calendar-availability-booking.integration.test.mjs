import { expect, test } from 'vitest';
import {
  calendarEventsOwnedScope,
  calendarFreeBusyScope,
  gmailScopes,
  hashOAuthValue,
} from '../../artifacts/api-server/src/lib/gmail-oauth-config.ts';
import { drainCalendarConfirmations } from '../../artifacts/api-server/src/lib/calendar-confirmations.ts';
import { createGoogleServiceFixture } from './helpers/google-service-fixture.mjs';

const fixture = createGoogleServiceFixture();
const {
  account,
  accounts,
  callback,
  calendarEventRequests,
  calendarEvents,
  calls,
  connectCalendar,
  connectCalendarBooking,
  edge,
  h,
  json,
  startCalendar,
  startCalendarBooking,
} = fixture;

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

test('a disabled Google Calendar API is diagnosed without removing Gmail authorization', async () => {
  const owner = await connectCalendar(account());
  fixture.calendarResponse = () =>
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
  fixture.calendarResponse = () =>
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
  fixture.calendarResponse = () =>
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

test('Calendar authorization is per-user, incremental, and stores only free/busy permission', async () => {
  const owner = account();
  const url = await startCalendar(owner);
  expect(url.searchParams.get('scope').split(' ')).toEqual([
    ...gmailScopes,
    calendarFreeBusyScope,
  ]);
  expect(url.searchParams.get('include_granted_scopes')).toBe('true');
  fixture.scopes = [...gmailScopes, calendarFreeBusyScope];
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
  fixture.scopes = [...gmailScopes];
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
  fixture.scopes = [...gmailScopes, calendarFreeBusyScope];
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
  fixture.calendarResponse = (_user, init) => {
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
  fixture.scopes = [
    ...gmailScopes,
    calendarFreeBusyScope,
    calendarEventsOwnedScope,
  ];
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
  fixture.mailboxResponse = (owner, target) => {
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
  fixture.mailboxResponse = (_owner, target) =>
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
  fixture.mailboxResponse = () =>
    json({ messages: [{ id: 'verified-confirmation' }] });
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

  fixture.calendarResponse = () =>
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
  fixture.calendarEventResponse = () =>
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
  fixture.calendarEventResponse = () => {
    if (firstAttempt) {
      firstAttempt = false;
      fixture.calendarResponse = () =>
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
  fixture.calendarEventResponse = (_owner, _url, _init, event) => {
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
    fixture.calendarEventResponse = () => {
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
