import { afterAll, beforeAll, beforeEach, expect, vi } from 'vitest';
import { serviceHarness, edge, json } from './service-harness.mjs';
import {
  calendarEventsOwnedScope,
  calendarFreeBusyScope,
  gmailScopes,
} from '../../../artifacts/api-server/src/lib/gmail-oauth-config.ts';

const realFetch = globalThis.fetch;

export function createGoogleServiceFixture() {
  let harness;
  const accounts = new Map();
  const calls = [];
  const calendarEvents = new Map();
  const calendarEventRequests = [];
  const fixture = {
    accounts,
    calls,
    calendarEvents,
    calendarEventRequests,
    edge,
    json,
    scopes: gmailScopes,
    refreshStatus: 200,
    revokeStatus: 200,
    mailboxResponse: null,
    calendarResponse: null,
    calendarEventResponse: null,
    tokenHook: null,
    h: new Proxy(
      {},
      {
        get(_target, property) {
          if (!harness)
            throw new Error('Google service fixture was used before setup.');
          const value = Reflect.get(harness, property, harness);
          return typeof value === 'function' ? value.bind(harness) : value;
        },
      },
    ),
  };

  async function oauthTokenResponse(init) {
    const body = new URLSearchParams(init.body);
    const refresh = body.get('grant_type') === 'refresh_token';
    const owner = refresh
      ? body.get('refresh_token').slice(8)
      : body.get('code');
    if (fixture.tokenHook) await fixture.tokenHook(owner);
    if (refresh && fixture.refreshStatus !== 200)
      return json({}, fixture.refreshStatus);
    return json({
      access_token: `access:${owner}`,
      refresh_token: `refresh:${owner}`,
      token_type: 'Bearer',
      expires_in: 3600,
      scope: fixture.scopes.join(' '),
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
    harness = await serviceHarness();
    fixture.google = vi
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
        if (target.endsWith('/revoke')) return json({}, fixture.revokeStatus);
        if (target.endsWith('/token')) return oauthTokenResponse(init);
        const token = new Headers(init.headers).get('Authorization');
        const owner = token?.slice('Bearer access:'.length);
        if (!accounts.has(owner))
          throw new Error('Unexpected or cross-owner OAuth token');
        if (target.endsWith('/profile'))
          return json({ emailAddress: accounts.get(owner) });
        if (target.endsWith('/freeBusy'))
          return fixture.calendarResponse(owner, init);
        if (target.includes('/events?')) {
          const event = JSON.parse(init.body);
          calendarEventRequests.push({
            owner,
            target,
            method: init.method,
            event,
          });
          calendarEvents.set(event.id, event);
          return fixture.calendarEventResponse(owner, target, init, event);
        }
        if (target.includes('/events/'))
          return calendarEventLookup(owner, target, init);
        return fixture.mailboxResponse(owner, target, init);
      });
  });

  beforeEach(() => {
    fixture.scopes = gmailScopes;
    fixture.refreshStatus = 200;
    fixture.revokeStatus = 200;
    fixture.mailboxResponse = (_owner, url) =>
      url.includes('/messages/send')
        ? json({ id: 'sent-from-personal-gmail' })
        : json({ messages: [] });
    fixture.calendarResponse = () =>
      json({ calendars: { primary: { busy: [] } } });
    fixture.calendarEventResponse = (_owner, _url, _init, event) => json(event);
    calendarEvents.clear();
    calendarEventRequests.length = 0;
    calls.length = 0;
    fixture.tokenHook = null;
    edge.getUser.mockImplementation(async (id) => ({
      emailAddresses: [
        {
          emailAddress: accounts.get(id),
          verification: { status: 'verified' },
        },
      ],
    }));
  });

  afterAll(async () => {
    fixture.google?.mockRestore();
    await harness?.close();
    vi.unstubAllEnvs();
  });

  function account() {
    const owner = fixture.h.identity();
    accounts.set(owner, `${owner}@example.invalid`);
    return owner;
  }

  async function start(owner, session = 'test-session') {
    const response = await fixture.h.request('/gmail/authorization', {
      user: owner,
      session,
      method: 'POST',
    });
    expect(response.status, await response.clone().text()).toBe(200);
    return new URL((await response.json()).authorizationUrl);
  }

  async function startCalendar(owner) {
    const response = await fixture.h.request('/calendar/authorization', {
      user: owner,
      method: 'POST',
    });
    expect(response.status, await response.clone().text()).toBe(200);
    return new URL((await response.json()).authorizationUrl);
  }

  async function startCalendarBooking(owner) {
    const response = await fixture.h.request(
      '/calendar/booking-authorization',
      {
        user: owner,
        method: 'POST',
      },
    );
    expect(response.status, await response.clone().text()).toBe(200);
    return new URL((await response.json()).authorizationUrl);
  }

  async function callback(owner, state, extra = {}) {
    const query = new URLSearchParams({
      state,
      code: owner,
      ...extra.query,
    });
    return fixture.h.request(`/gmail/oauth/callback?${query}`, {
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

  async function connectCalendar(owner) {
    fixture.scopes = [...gmailScopes, calendarFreeBusyScope];
    const url = await startCalendar(owner);
    const response = await callback(owner, url.searchParams.get('state'));
    expect(response.headers.get('location')).toContain('calendar=connected');
    return owner;
  }

  async function connectCalendarBooking(owner) {
    await connectCalendar(owner);
    fixture.scopes = [
      ...gmailScopes,
      calendarFreeBusyScope,
      calendarEventsOwnedScope,
    ];
    const url = await startCalendarBooking(owner);
    const response = await callback(owner, url.searchParams.get('state'));
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe(
      'https://glyph.example/availability?calendarBooking=connected',
    );
    return owner;
  }

  return Object.assign(fixture, {
    account,
    callback,
    connect,
    connectCalendar,
    connectCalendarBooking,
    start,
    startCalendar,
    startCalendarBooking,
  });
}
