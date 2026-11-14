import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';

const source = await readFile(
  new URL('../extensions/glyph-gmail/bridge.js', import.meta.url),
  'utf8',
);
function bridgeFixture() {
  let listener;
  const calls = [];
  const sandbox = vm.createContext({
    URL,
    location: new URL('https://glyph.rocks/gmail'),
    chrome: {
      runtime: {
        id: 'own-extension',
        onMessage: {
          addListener: (value) => {
            listener = value;
          },
        },
      },
    },
    fetch: async (url, options) => {
      calls.push({ url: String(url), options });
      return Response.json({ timezone: 'UTC', slots: [] });
    },
  });
  vm.runInContext(source, sandbox);
  return {
    calls,
    send: (action, data, id = 'own-extension') =>
      new Promise((resolve) => {
        const held = listener(
          { channel: 'glyph:bridge', action, data },
          { id },
          resolve,
        );
        if (held === undefined) resolve(undefined);
      }),
  };
}
test('Calendar bridge fixes method and same-origin path while retaining app cookies', async () => {
  const f = bridgeFixture();
  const input = { startDate: '2026-11-16', days: 7, durationMinutes: 30 };
  for (const [action, method, path] of [
    ['calendarAvailability', 'GET', '/api/glyph/calendar/availability'],
    ['calendarSlots', 'POST', '/api/glyph/calendar/slots'],
    ['calendarAuthorization', 'POST', '/api/glyph/calendar/authorization'],
    [
      'calendarBookingAuthorization',
      'POST',
      '/api/glyph/calendar/booking-authorization',
    ],
    ['calendarBookingOffer', 'POST', '/api/glyph/calendar/booking-offers'],
  ]) {
    assert.equal((await f.send(action, input)).ok, true);
    const call = f.calls.at(-1);
    assert.equal(call.url, `https://glyph.rocks${path}`);
    assert.equal(call.options.method, method);
    assert.equal(call.options.credentials, 'include');
    assert.equal(call.options.cache, 'no-store');
    assert.equal(call.options.headers.Authorization, undefined);
    if (method === 'POST')
      assert.deepEqual(JSON.parse(call.options.body), input);
  }
});
test('Calendar bridge rejects foreign extensions and arbitrary paths', async () => {
  const f = bridgeFixture();
  assert.equal(await f.send('calendarSlots', {}, 'other-extension'), undefined);
  assert.equal((await f.send('https://attacker.invalid', {})).ok, false);
  assert.equal(f.calls.length, 0);
});
