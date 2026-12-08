import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import FakeTimers from '@sinonjs/fake-timers';
import { PUBLISHED_GLYPH_ORIGIN } from '../artifacts/glyph/src/lib/tracking-origin.ts';

const source = await readFile(
  new URL('../extensions/glyph-gmail/gmail.js', import.meta.url),
  'utf8',
);
const clocks = new Set();
// Advance virtual browser time and flush promise/observer jobs, never sleep.
const wait = async (ms = 25) => {
  for (const clock of clocks) await clock.tickAsync(ms);
};
const messagingSource = await readFile(
  new URL('../extensions/glyph-gmail/messaging.js', import.meta.url),
  'utf8',
);
const calendarSource = await readFile(
  new URL('../extensions/glyph-gmail/calendar.js', import.meta.url),
  'utf8',
);
const composePolicySource = await readFile(
  new URL('../extensions/glyph-gmail/compose-policy.js', import.meta.url),
  'utf8',
);
const gmailDomSource = await readFile(
  new URL('../extensions/glyph-gmail/gmail-dom.js', import.meta.url),
  'utf8',
);
const gmailTrackingSource = await readFile(
  new URL('../extensions/glyph-gmail/gmail-tracking.js', import.meta.url),
  'utf8',
);
const gmailLifecycleSource = await readFile(
  new URL('../extensions/glyph-gmail/gmail-lifecycle.js', import.meta.url),
  'utf8',
);
const popupSource = await readFile(
  new URL('../extensions/glyph-gmail/popup.js', import.meta.url),
  'utf8',
);
const originPolicySource = await readFile(
  new URL('../extensions/glyph-gmail/trusted-origin.js', import.meta.url),
  'utf8',
);

test('the popup keeps its successful connect state when its older startup status finishes late', async (t) => {
  let finishStatus;
  const dom = new JSDOM(
    '<input id="origin"><button id="connect"></button><button id="refresh"></button><button id="disconnect"></button><p id="error"></p><p id="state"></p><div id="account"></div>',
    { url: 'chrome-extension://glyph/popup.html', runScripts: 'outside-only' },
  );
  t.after(() => dom.window.close());
  dom.window.chrome = { permissions: { request: async () => true } };
  dom.window.glyphMessaging = {
    send: ({ action }) =>
      action === 'status'
        ? new Promise((resolve) => {
            finishStatus = resolve;
          })
        : Promise.resolve({
            ok: true,
            data: { origin: PUBLISHED_GLYPH_ORIGIN },
          }),
  };
  dom.window.eval(originPolicySource);
  dom.window.eval(popupSource);
  await Promise.resolve();
  dom.window.document.getElementById('connect').click();
  await new Promise(setImmediate);
  assert.equal(
    dom.window.document.getElementById('state').textContent,
    'Finish connecting on the Glyph tab',
  );
  finishStatus({
    ok: true,
    data: {
      connected: false,
      error: 'Not connected yet. Click Connect Glyph.',
    },
  });
  await new Promise(setImmediate);
  assert.equal(
    dom.window.document.getElementById('state').textContent,
    'Finish connecting on the Glyph tab',
  );
  assert.match(
    dom.window.document.getElementById('account').textContent,
    /Connect Gmail/,
  );
});

test('missing Chrome runtime at startup has safe recovery without editing or sending', async (t) => {
  for (const options of [{ noRuntime: true }, { noChrome: true }]) {
    const f = fixture(t, options);
    await wait();
    assert.equal(f.button().disabled, true);
    assert.equal(
      f.document.querySelector('.glyph-native-recovery').hidden,
      false,
    );
    assert.match(
      f.document.querySelector('.glyph-native-status').textContent,
      /reload Gmail/i,
    );
    assert.equal(f.body.innerHTML, f.original);
    assert.equal(f.calls.length, 0);
    let sent = 0;
    f.document.getElementById('send0').addEventListener('click', () => sent++);
    f.document.getElementById('send0').click();
    assert.equal(sent, 1);
  }
});

test('losing sendMessage after Gmail opens never leaks the raw TypeError', async (t) => {
  const f = fixture(t);
  await wait();
  delete f.window.chrome.runtime.sendMessage;
  await f.add();
  const status = f.document.querySelector('.glyph-native-status').textContent;
  assert.match(status, /wait until Gmail saves your draft/i);
  assert.doesNotMatch(status, /Cannot read properties/);
  assert.equal(
    f.document.querySelector('.glyph-native-recovery').hidden,
    false,
  );
  assert.equal(f.body.innerHTML, f.original);
});

test('context invalidation during preparation preserves the draft and shows recovery', async (t) => {
  const f = fixture(t, {
    beforeResponse: async () => {
      throw new Error('Extension context invalidated.');
    },
  });
  await f.add();
  assert.match(
    f.document.querySelector('.glyph-native-status').textContent,
    /reload Gmail/i,
  );
  assert.equal(f.body.innerHTML, f.original);
  assert.equal(f.body.querySelector('.glyph-native-footer'), null);
  assert.equal(f.button().disabled, true);
});

test('background transport errors become actionable recovery messages', async (t) => {
  const f = fixture(t, {
    runtimeEnvelopeError:
      "Cannot read properties of undefined (reading 'sendMessage')",
  });
  await wait();
  assert.match(
    f.document.querySelector('.glyph-native-status').textContent,
    /reload Gmail/i,
  );
  assert.doesNotMatch(
    f.document.querySelector('.glyph-native-status').textContent,
    /Cannot read properties/,
  );
});

test('closed ports and missing receivers recover without changing draft content', async (t) => {
  for (const message of [
    'Could not establish connection. Receiving end does not exist.',
    'The message port closed before a response was received.',
    'The message channel closed before a response was received.',
  ]) {
    const f = fixture(t, {
      beforeResponse: async () => {
        throw new Error(message);
      },
    });
    await f.add();
    assert.match(
      f.document.querySelector('.glyph-native-status').textContent,
      /reload Gmail/i,
    );
    assert.equal(f.body.innerHTML, f.original);
    assert.equal(f.button().disabled, true);
  }
});

test('a disposed in-flight script cannot attach stale tracking after reinjection', async (t) => {
  const f = fixture(t, {
    beforeResponse: async (window) => window.eval(source),
  });
  await f.add();
  assert.equal(f.document.querySelectorAll('.glyph-native-toolbar').length, 1);
  assert.equal(f.body.querySelector('.glyph-native-footer'), null);
  assert.equal(f.body.innerHTML, f.original);
});

test('manifest and popup enforce the exact trusted Glyph origin', async () => {
  const manifest = JSON.parse(
    await readFile(
      new URL('../extensions/glyph-gmail/manifest.json', import.meta.url),
      'utf8',
    ),
  );
  assert.equal(manifest.version, '0.7.5');
  assert.deepEqual(manifest.optional_host_permissions, [
    `${PUBLISHED_GLYPH_ORIGIN}/*`,
  ]);
  assert.deepEqual(manifest.host_permissions, ['https://mail.google.com/*']);
  assert.deepEqual(manifest.content_scripts[0].js, [
    'messaging.js',
    'calendar.js',
    'compose-policy.js',
    'gmail-dom.js',
    'gmail-tracking.js',
    'gmail-lifecycle.js',
    'gmail.js',
  ]);
  const popup = await readFile(
    new URL('../extensions/glyph-gmail/popup.html', import.meta.url),
    'utf8',
  );
  assert.ok(popup.includes('id="origin" type="url" readonly'));
  assert.ok(
    popup.indexOf('src="trusted-origin.js"') <
      popup.indexOf('src="messaging.js"'),
  );
  assert.ok(popup.indexOf('src="messaging.js"') >= 0);
  assert.ok(
    popup.indexOf('src="messaging.js"') < popup.indexOf('src="popup.js"'),
  );
});

test('lost runtime removes only generated tracking before native Send proceeds', async (t) => {
  const f = fixture(t);
  await f.add();
  assert.ok(f.body.querySelector('.glyph-native-footer'));
  delete f.window.chrome.runtime.id;
  let sent = 0;
  f.document.getElementById('send0').addEventListener('click', () => sent++);
  f.document.getElementById('send0').click();
  assert.equal(sent, 1);
  assert.equal(f.body.querySelector('.glyph-native-footer'), null);
  assert.equal(f.body.querySelector('a').href, 'https://example.com/pitch');
  assert.match(f.body.textContent, /Hi there/);
  assert.equal(f.button().disabled, true);
});

test('script reinjection cleans up the old toolbar and handlers', async (t) => {
  const f = fixture(t);
  await f.add();
  const oldButton = f.button();
  f.window.eval(source);
  await wait();
  assert.equal(f.document.querySelectorAll('.glyph-native-toolbar').length, 1);
  assert.equal(f.body.querySelector('.glyph-native-footer'), null);
  const before = f.calls.length;
  oldButton.click();
  await wait();
  assert.equal(f.calls.length, before);
  await f.add();
  assert.equal(f.body.querySelectorAll('.glyph-native-footer').length, 1);
});

test('DOM handoff retires a previous world without its global reference and preserves edits', async (t) => {
  const f = fixture(t);
  await f.add();
  const oldButton = f.button();
  const edit = f.document.createElement('p');
  edit.textContent = 'Unsaved user edit';
  f.body.append(edit);
  let saves = 0;
  let sends = 0;
  f.body.addEventListener('input', () => saves++);
  f.document.getElementById('send0').addEventListener('click', () => sends++);
  delete f.window.glyphCompose;
  f.window.eval(messagingSource);
  f.window.eval(source);
  await wait();
  assert.equal(f.document.querySelectorAll('.glyph-native-toolbar').length, 1);
  assert.equal(f.body.innerHTML, f.original + '<p>Unsaved user edit</p>');
  assert.equal(saves, 1);
  assert.equal(sends, 0);
  const before = f.calls.length;
  oldButton.click();
  await wait();
  assert.equal(f.calls.length, before);
  await f.add();
  assert.equal(f.body.querySelectorAll('.glyph-native-footer').length, 1);
});

test('a pre-handoff orphaned toolbar fails safely without rewriting its draft', async (t) => {
  const f = fixture(t);
  await wait();
  f.window.glyphCompose.dispose();
  delete f.window.glyphCompose;
  const toolbar = f.document.createElement('div');
  toolbar.className = 'glyph-native-toolbar';
  toolbar.innerHTML =
    '<button type="button">Add glyph</button><span class="glyph-native-status">Extension context invalidated.</span>';
  f.body.parentElement.insertBefore(toolbar, f.body);
  const before = f.calls.length;
  f.window.eval(source);
  await wait();
  assert.equal(toolbar.querySelector('button').disabled, true);
  assert.match(toolbar.textContent, /reload Gmail once/i);
  assert.equal(f.body.innerHTML, f.original);
  assert.equal(f.calls.length, before);
  assert.equal(f.document.querySelectorAll('.glyph-native-toolbar').length, 1);
});
function editor(index = 0, inline = false) {
  const tag = inline ? 'form' : 'div';
  return `<${tag} ${inline ? '' : 'class="M9"'} id="compose${index}"><input name="subjectbox" value="A proposal">
    <div email="recipient@example.com" id="recipient${index}"></div>
    <div><div role="textbox" contenteditable="true" g_editable="true" id="body${index}"><b>Hi there</b>, see <a href="https://example.com/pitch">the proposal</a><div>https://example.com/docs</div><div class="gmail_quote">Quoted <a href="https://example.com/old">history</a></div></div></div>
    <div class="send-controls"><button type="button" aria-label="Send" id="send${index}">Send</button></div></${tag}>`;
}
// Test harness construction is reusable setup, not a single test case.
function fixture(t, options = {}) {
  const dom = new JSDOM(
    `<a aria-label="Google Account: Owner (owner@example.com)" href="https://accounts.google.com/SignOutOptions"></a>${editor(0, options.inline)}${options.two ? editor(1) : ''}`,
    { url: 'https://mail.google.com/mail/u/0/', runScripts: 'outside-only' },
  );
  const clock = FakeTimers.withGlobal(dom.window).install({
    now: Date.UTC(2026, 10, 4, 12),
    toFake: [
      'Date',
      'setTimeout',
      'clearTimeout',
      'setInterval',
      'clearInterval',
    ],
  });
  clocks.add(clock);
  t.after(() => {
    dom.window.glyphCompose?.dispose();
    clocks.delete(clock);
    clock.uninstall();
    dom.window.close();
  });
  const calls = [];
  const original = dom.window.document.getElementById('body0').innerHTML;
  async function preparedResponse(message) {
    if (options.beforeResponse) await options.beforeResponse(dom.window);
    if (options.fail) return { ok: false, error: 'Connection unavailable' };
    return {
      ok: true,
      data: {
        messageId: 'native-1',
        markerUrl: `${PUBLISHED_GLYPH_ORIGIN}/gmail?glyph=unique`,
        pixelUrl: message.data.trackOpens
          ? `${PUBLISHED_GLYPH_ORIGIN}/api/glyph/t/unique.gif`
          : null,
        links: message.data.trackClicks
          ? message.data.urls.map((url, i) => ({
              url,
              trackingUrl: `${PUBLISHED_GLYPH_ORIGIN}/api/glyph/l/token${i}`,
            }))
          : [],
      },
    };
  }
  dom.window.chrome = {
    runtime: {
      id: 'glyph-test-extension',
      sendMessage: async (message) => {
        calls.push(message);
        const custom = await options.request?.(message, dom.window);
        if (custom !== undefined) return custom;
        if (options.runtimeEnvelopeError)
          return { ok: false, error: options.runtimeEnvelopeError };
        if (message.action === 'setup')
          return { ok: true, data: { opened: true } };
        if (message.action === 'context' && options.contextError)
          return { ok: false, error: options.contextError };
        if (message.action === 'context')
          return {
            ok: true,
            data: {
              email: options.email || 'owner@example.com',
              settings: { defaultTrackOpens: true, defaultTrackClicks: true },
            },
          };
        if (message.action === 'prepare') {
          return preparedResponse(message);
        }
        throw new Error('Unexpected extension action');
      },
    },
  };
  if (options.noRuntime) delete dom.window.chrome.runtime;
  if (options.noChrome) delete dom.window.chrome;
  dom.window.eval(messagingSource);
  dom.window.eval(calendarSource);
  dom.window.eval(composePolicySource);
  dom.window.eval(gmailDomSource);
  dom.window.eval(gmailTrackingSource);
  dom.window.eval(gmailLifecycleSource);
  dom.window.eval(source);
  const document = dom.window.document;
  return {
    window: dom.window,
    document,
    calls,
    original,
    body: document.getElementById('body0'),
    button: () =>
      document.querySelector('#compose0 .glyph-native-toolbar button'),
    add: async () => {
      await wait();
      document.querySelector('#compose0 .glyph-native-toolbar button').click();
      await wait();
    },
  };
}

function calendarFixture(t, options = {}) {
  return fixture(t, {
    ...options,
    request: async (message, window) => {
      const custom = await options.calendarRequest?.(message, window);
      if (custom !== undefined) return custom;
      if (message.action === 'calendarAvailability')
        return {
          ok: true,
          data: {
            connected: true,
            calendarConnected: options.calendarConnected !== false,
            bookingConnected: options.bookingConnected !== false,
            email: options.calendarEmail ?? 'owner@example.com',
            timezone: 'America/Los_Angeles',
            slotMinutes: 30,
          },
        };
      if (message.action === 'calendarSlots')
        return options.calendarError
          ? { ok: false, error: options.calendarError }
          : {
              ok: true,
              data: {
                timezone: 'America/Los_Angeles',
                slots: [
                  {
                    start: '2026-11-16T17:00:00.000Z',
                    end: '2026-11-16T17:30:00.000Z',
                  },
                  {
                    start: '2026-11-16T18:00:00.000Z',
                    end: '2026-11-16T18:30:00.000Z',
                  },
                ],
              },
            };
      if (message.action === 'calendarBookingOffer')
        return options.bookingError
          ? { ok: false, error: options.bookingError }
          : {
              ok: true,
              data: {
                bookingUrl:
                  options.bookingUrl ??
                  `https://glyph.rocks/book/${'A'.repeat(43)}`,
              },
            };
      if (['calendarConnect', 'calendarSettings'].includes(message.action))
        return { ok: true, data: { opened: true } };
    },
  });
}

async function openCalendar(f) {
  await wait();
  f.document.querySelector('#compose0 .glyph-calendar-toggle').click();
  await wait();
  return f.document.querySelector('#compose0 .glyph-native-calendar');
}

test('Gmail has its own availability picker outside the outgoing body without touching Send', async (t) => {
  const f = calendarFixture(t);
  let sent = 0;
  f.document.getElementById('send0').addEventListener('click', () => sent++);
  const panel = await openCalendar(f);
  assert.equal(panel.hidden, false);
  assert.equal(panel.closest('[contenteditable="true"]'), null);
  assert.match(panel.textContent, /saved custom hours/);
  assert.match(panel.textContent, /America\/Los_Angeles/);
  panel.querySelector('.glyph-calendar-find').click();
  await wait();
  assert.equal(panel.querySelectorAll('.glyph-calendar-slot').length, 2);
  assert.equal(f.body.innerHTML, f.original);
  assert.equal(sent, 0);
  const call = f.calls.find((item) => item.action === 'calendarSlots');
  assert.deepEqual(JSON.parse(JSON.stringify(call.data)), {
    startDate: '2026-11-04',
    days: 7,
    durationMinutes: 30,
  });
});

test('explicit availability insertion preserves text, links, quotes, attachments and native Send', async (t) => {
  const f = calendarFixture(t);
  const quote = f.body.querySelector('.gmail_quote');
  const anchor = f.body.querySelector('a');
  const attachment = f.document.createElement('div');
  attachment.textContent = 'Existing attachment';
  f.document.getElementById('compose0').append(attachment);
  let sent = 0;
  f.document.getElementById('send0').addEventListener('click', () => sent++);
  const panel = await openCalendar(f);
  panel.querySelector('.glyph-calendar-find').click();
  await wait();
  panel.querySelector('.glyph-calendar-insert').click();
  await wait();
  const inserted = f.body.querySelector('.glyph-availability-text');
  assert.match(
    inserted.textContent,
    /Choose one of these times \(America\/Los_Angeles\)/,
  );
  assert.match(inserted.textContent, /Mon, Nov 16.*Book this time/);
  assert.equal(inserted.querySelectorAll('a').length, 2);
  assert.equal(
    new URL(inserted.querySelector('a').href).origin,
    'https://glyph.rocks',
  );
  assert.equal(
    new URL(inserted.querySelector('a').href).searchParams.get('slot'),
    '2026-11-16T17:00:00.000Z',
  );
  assert.equal(inserted.nextElementSibling, quote);
  assert.equal(f.body.querySelector('a'), anchor);
  assert.equal(anchor.href, 'https://example.com/pitch');
  assert.equal(attachment.isConnected, true);
  assert.equal(sent, 0);
  f.document.getElementById('send0').click();
  assert.equal(sent, 1);
});

test('failed booking-link creation can be retried without editing or sending the draft', async (t) => {
  const options = {
    bookingError: 'Calendar permission expired. Reconnect Calendar.',
  };
  const f = calendarFixture(t, options);
  const panel = await openCalendar(f);
  panel.querySelector('.glyph-calendar-find').click();
  await wait();
  const insert = panel.querySelector('.glyph-calendar-insert');
  insert.click();
  await wait();
  assert.match(
    panel.querySelector('[role="status"]').textContent,
    /permission expired/,
  );
  assert.equal(f.body.innerHTML, f.original);
  assert.equal(insert.disabled, false);
  options.bookingError = null;
  insert.click();
  await wait();
  assert.equal(
    f.calls.filter((call) => call.action === 'calendarBookingOffer').length,
    2,
  );
  assert.equal(f.body.querySelectorAll('.glyph-availability-text a').length, 2);
});

test('changed search fields discard an in-flight booking insertion without altering the draft', async (t) => {
  let finish;
  const f = calendarFixture(t, {
    calendarRequest: (message) =>
      message.action === 'calendarBookingOffer'
        ? new Promise((resolve) => {
            finish = resolve;
          })
        : undefined,
  });
  const panel = await openCalendar(f);
  panel.querySelector('.glyph-calendar-find').click();
  await wait();
  panel.querySelector('.glyph-calendar-insert').click();
  await wait();
  const days = panel.querySelectorAll('select')[0];
  days.value = '3';
  days.dispatchEvent(new f.window.Event('change', { bubbles: true }));
  finish({
    ok: true,
    data: { bookingUrl: `https://glyph.rocks/book/${'A'.repeat(43)}` },
  });
  await wait();
  assert.equal(f.body.innerHTML, f.original);
  assert.equal(panel.querySelector('.glyph-calendar-insert').hidden, true);
  assert.match(
    panel.querySelector('[role="status"]').textContent,
    /Search again/,
  );
});

test('Calendar failure is actionable and reconnect/custom hours do not edit the Gmail draft', async (t) => {
  const f = calendarFixture(t, {
    calendarError: 'The app administrator must enable Google Calendar API.',
  });
  const panel = await openCalendar(f);
  panel.querySelector('.glyph-calendar-find').click();
  await wait();
  assert.match(
    panel.querySelector('[role="status"]').textContent,
    /administrator must enable/,
  );
  panel.querySelectorAll('button')[0].click();
  panel.querySelectorAll('button')[1].click();
  await wait();
  assert.ok(f.calls.some((call) => call.action === 'calendarSettings'));
  assert.ok(f.calls.some((call) => call.action === 'calendarConnect'));
  assert.equal(f.body.innerHTML, f.original);
  assert.equal(panel.querySelectorAll('.glyph-calendar-slot').length, 0);
});

test('booking selection shows a count and explains why insertion is unavailable', async (t) => {
  const f = calendarFixture(t);
  const panel = await openCalendar(f);
  panel.querySelector('.glyph-calendar-find').click();
  await wait();
  const insert = panel.querySelector('.glyph-calendar-insert');
  assert.match(insert.textContent, /\(2\)/);
  assert.match(panel.querySelector('[role="status"]').textContent, /2 of 5/);
  for (const check of panel.querySelectorAll('.glyph-calendar-slot input'))
    check.click();
  assert.equal(insert.disabled, true);
  assert.match(insert.textContent, /Select at least one/);
  assert.match(
    panel.querySelector('[role="status"]').textContent,
    /No times selected/,
  );
  insert.click();
  assert.equal(
    f.calls.some((call) => call.action === 'calendarBookingOffer'),
    false,
  );
  panel.querySelector('.glyph-calendar-slot input').click();
  assert.equal(insert.disabled, false);
  assert.match(insert.textContent, /\(1\)/);
});

test('duplicate insertion clicks cannot create multiple offers and account changes prevent draft insertion', async (t) => {
  let finish;
  const f = calendarFixture(t, {
    calendarRequest: (message) =>
      message.action === 'calendarBookingOffer'
        ? new Promise((resolve) => {
            finish = resolve;
          })
        : undefined,
  });
  const panel = await openCalendar(f);
  panel.querySelector('.glyph-calendar-find').click();
  await wait();
  const insert = panel.querySelector('.glyph-calendar-insert');
  insert.click();
  await wait();
  insert.dispatchEvent(new f.window.MouseEvent('click', { bubbles: true }));
  assert.equal(
    f.calls.filter((call) => call.action === 'calendarBookingOffer').length,
    1,
  );
  assert.equal(
    panel.querySelector('.glyph-calendar-slot input').disabled,
    true,
  );
  f.document
    .querySelector('a[aria-label^="Google Account"]')
    .setAttribute('aria-label', 'Google Account: Other (other@example.com)');
  finish({
    ok: true,
    data: { bookingUrl: `https://glyph.rocks/book/${'A'.repeat(43)}` },
  });
  await wait();
  assert.equal(f.body.innerHTML, f.original);
  assert.match(
    panel.querySelector('[role="status"]').textContent,
    /same account/,
  );
  assert.equal(insert.disabled, false);
});

test('unapproved or mismatched Calendar accounts cannot search or insert availability', async (t) => {
  for (const options of [
    { calendarConnected: false },
    { calendarEmail: 'other@example.com' },
  ]) {
    const f = calendarFixture(t, options);
    const panel = await openCalendar(f);
    assert.equal(panel.querySelector('.glyph-calendar-find').disabled, true);
    assert.match(
      panel.querySelector('[role="status"]').textContent,
      /Approve Calendar|same account/,
    );
    assert.equal(f.body.innerHTML, f.original);
    assert.equal(
      f.calls.some((call) => call.action === 'calendarSlots'),
      false,
    );
  }
});

test('booking scope is a separate opt-in and no invitation exists before confirmation', async (t) => {
  const f = calendarFixture(t, { bookingConnected: false });
  const panel = await openCalendar(f);
  panel.querySelector('.glyph-calendar-find').click();
  await wait();
  assert.equal(
    f.calls.some((call) => call.action === 'calendarBookingOffer'),
    false,
  );
  assert.equal(f.body.innerHTML, f.original);
  const enable = [...panel.querySelectorAll('button')].find((button) =>
    /Enable booking links/.test(button.textContent),
  );
  assert.ok(enable);
  enable.click();
  await wait();
  assert.ok(f.calls.some((call) => call.action === 'calendarConnect'));
  assert.match(
    panel.querySelector('[role="status"]').textContent,
    /Complete Google permission/,
  );
  assert.equal(f.body.innerHTML, f.original);
});

test('availability insertion retains tracking and refreshes without replacing either compose window', async (t) => {
  const f = calendarFixture(t, { two: true });
  const second = f.document.getElementById('body1');
  const secondHtml = second.innerHTML;
  await f.add();
  assert.ok(f.body.querySelector('.glyph-native-footer'));
  const panel = await openCalendar(f);
  panel.querySelector('.glyph-calendar-find').click();
  await wait();
  panel.querySelector('.glyph-calendar-insert').click();
  await wait();
  assert.ok(f.body.querySelector('.glyph-native-footer'));
  assert.equal(f.body.querySelectorAll('.glyph-availability-text a').length, 2);
  await wait(1000);
  assert.equal(f.calls.filter((c) => c.action === 'prepare').length, 2);
  assert.equal(f.button().textContent, 'Remove glyph');
  assert.equal(second.innerHTML, secondHtml);
  assert.equal(f.body.querySelectorAll('.glyph-availability-text').length, 1);
});

test('changing the search invalidates stale slots and closing a compose retires pending Calendar work', async (t) => {
  const f = calendarFixture(t);
  const panel = await openCalendar(f);
  panel.querySelector('.glyph-calendar-find').click();
  await wait();
  panel.querySelector('select').value = '14';
  panel.querySelector('select').dispatchEvent(new f.window.Event('change'));
  assert.equal(panel.querySelectorAll('.glyph-calendar-slot').length, 0);
  assert.equal(panel.querySelector('.glyph-calendar-insert').hidden, true);
  const g = calendarFixture(t, {
    calendarRequest: async (message, window) => {
      if (message.action === 'calendarSlots') window.glyphCompose.dispose();
    },
  });
  const stale = await openCalendar(g);
  stale.querySelector('.glyph-calendar-find').click();
  await wait();
  assert.equal(g.document.querySelector('.glyph-native-toolbar'), null);
  assert.equal(g.body.innerHTML, g.original);
});

test('compact controls stay beside native Send and outside compose and reply message bodies', async (t) => {
  for (const inline of [false, true]) {
    const f = fixture(t, { inline });
    await wait();
    const toolbar = f.document.querySelector('.glyph-native-toolbar');
    const send = f.document.getElementById('send0');
    assert.equal(toolbar.parentElement, send.parentElement);
    assert.equal(toolbar.nextElementSibling, send);
    assert.equal(toolbar.getAttribute('role'), 'group');
    assert.equal(toolbar.getAttribute('aria-label'), 'Glyph tracking controls');
    assert.equal(toolbar.getAttribute('contenteditable'), 'false');
    assert.equal(toolbar.closest('[contenteditable="true"]'), null);
    assert.equal(f.body.querySelector('.glyph-native-toolbar'), null);
    assert.equal(f.body.innerHTML, f.original);
    assert.equal(toolbar.querySelector('details').open, false);
    assert.equal(toolbar.querySelector('.glyph-native-status').textContent, '');
    let sent = 0;
    send.addEventListener('click', () => sent++);
    toolbar.querySelector('summary').click();
    toolbar.querySelector('input').click();
    assert.equal(sent, 0);
    send.click();
    assert.equal(sent, 1);
  }
});

test('a missing connection offers setup instead of pretending to prepare tracking', async (t) => {
  const options = {
    contextError: 'Click the Glyph extension and connect your app first.',
  };
  const f = fixture(t, options);
  assert.equal(f.button().textContent, 'Checking…');
  assert.equal(f.button().disabled, true);
  await wait();
  assert.equal(f.button().textContent, 'Connect Glyph');
  assert.equal(f.button().disabled, false);
  await f.add();
  assert.equal(f.calls.filter((call) => call.action === 'setup').length, 1);
  assert.equal(f.calls.filter((call) => call.action === 'prepare').length, 0);
  assert.match(
    f.document.querySelector('.glyph-native-status').textContent,
    /setup tab/,
  );
  assert.equal(f.body.innerHTML, f.original);
  options.contextError = null;
  await f.add();
  assert.equal(f.button().textContent, 'Add glyph');
  assert.equal(f.calls.filter((call) => call.action === 'prepare').length, 0);
  await f.add();
  assert.equal(f.calls.filter((call) => call.action === 'prepare').length, 1);
});

test('nested Gmail Send cells get a separate full-width row, not a toolbar in the narrow button wrapper', async (t) => {
  const f = fixture(t);
  await wait();
  const root = f.document.getElementById('compose0');
  const cell = f.document.createElement('div');
  cell.className = 'btC';
  const narrow = f.document.createElement('div');
  narrow.className = 'gU Up';
  const send = f.document.getElementById('send0');
  root.querySelector('.send-controls').replaceWith(cell);
  cell.append(narrow);
  narrow.append(send);
  await wait(300);
  const toolbar = root.querySelector('.glyph-native-toolbar');
  assert.equal(toolbar.parentElement, cell);
  assert.equal(cell.firstElementChild, toolbar);
  assert.equal(toolbar.nextElementSibling, narrow);
  assert.equal(narrow.querySelector('.glyph-native-toolbar'), null);
  assert.equal(f.body.innerHTML, f.original);
});

test('a constrained Gmail action table gets a separate row outside all native cells', async (t) => {
  const f = fixture(t);
  const root = f.document.getElementById('compose0');
  const send = f.document.getElementById('send0');
  const table = f.document.createElement('table');
  table.innerHTML =
    '<tbody><tr><td class="btC" style="height:32px;overflow:hidden"><div class="gU Up"></div></td><td>Other controls</td></tr></tbody>';
  table.querySelector('.gU').append(send);
  root.querySelector('.send-controls').replaceWith(table);
  await wait(300);
  const toolbar = root.querySelector('.glyph-native-toolbar');
  assert.equal(toolbar.parentElement, table.parentElement);
  assert.equal(toolbar.nextElementSibling, table);
  assert.equal(table.querySelector('.glyph-native-toolbar'), null);
  assert.equal(f.body.innerHTML, f.original);
});

test('editor-only M9 wrappers use the enclosing compose footer rather than the clipped editor area', async (t) => {
  const f = fixture(t);
  const root = f.document.getElementById('compose0');
  root.classList.remove('M9');
  root.setAttribute('role', 'dialog');
  f.body.parentElement.className = 'M9';
  f.window.eval(source);
  await wait(300);
  const toolbar = root.querySelector('.glyph-native-toolbar');
  assert.equal(toolbar.parentElement, root.querySelector('.send-controls'));
  assert.equal(
    f.body.parentElement.querySelector('.glyph-native-toolbar'),
    null,
  );
  assert.equal(f.body.innerHTML, f.original);
});

test('a Gemini prompt editor inside the compose does not hide or capture Glyph controls', async (t) => {
  const f = fixture(t);
  const root = f.document.getElementById('compose0');
  const prompt = f.document.createElement('div');
  prompt.className = 'gemini-refine';
  prompt.innerHTML =
    '<div contenteditable="true" role="textbox" aria-label="Describe your change" id="prompt0"></div>';
  root.querySelector('.send-controls').before(prompt);
  f.window.eval(source);
  await wait(300);
  const toolbars = f.document.querySelectorAll('.glyph-native-toolbar');
  assert.equal(toolbars.length, 1);
  assert.equal(toolbars[0].closest('#compose0'), root);
  assert.equal(prompt.querySelector('.glyph-native-toolbar'), null);
  assert.equal(f.document.getElementById('prompt0').innerHTML, '');
  assert.equal(f.body.innerHTML, f.original);
});

test('Gmail editors without textbox roles remain discoverable and quoted editors are ignored', async (t) => {
  const f = fixture(t);
  f.body.removeAttribute('role');
  f.body.querySelector('.gmail_quote').innerHTML =
    '<div contenteditable="true" role="textbox">quoted editor</div>';
  const content = f.body.innerHTML;
  f.window.eval(source);
  await wait(300);
  assert.equal(f.document.querySelectorAll('.glyph-native-toolbar').length, 1);
  assert.equal(f.body.innerHTML, content);
});

test('editability attributes added after Gmail mounts trigger discovery', async (t) => {
  const f = fixture(t);
  f.body.removeAttribute('contenteditable');
  f.window.eval(source);
  await wait(300);
  assert.equal(f.document.querySelector('.glyph-native-toolbar'), null);
  f.body.setAttribute('contenteditable', 'true');
  await wait(300);
  assert.equal(f.document.querySelectorAll('.glyph-native-toolbar').length, 1);
  assert.equal(f.body.innerHTML, f.original);
});

test('Send controls can mount late or be replaced without duplicate toolbars or lost edits', async (t) => {
  const f = fixture(t, { inline: true });
  await wait();
  const root = f.document.getElementById('compose0');
  const toolbar = root.querySelector('.glyph-native-toolbar');
  root.querySelector('.send-controls').remove();
  f.body.append(' My unsent edits');
  await wait(300);
  assert.equal(toolbar.parentElement, root);
  assert.equal(f.document.querySelectorAll('.glyph-native-toolbar').length, 1);
  const controls = f.document.createElement('div');
  controls.className = 'send-controls';
  controls.innerHTML =
    '<div role="button" data-tooltip="Send (Ctrl-Enter)">Send</div>';
  root.append(controls);
  await wait(300);
  assert.equal(toolbar.parentElement, controls);
  assert.equal(toolbar.nextElementSibling.getAttribute('role'), 'button');
  assert.equal(f.document.querySelectorAll('.glyph-native-toolbar').length, 1);
  assert.equal(f.body.innerHTML, `${f.original} My unsent edits`);
  assert.equal(f.calls.filter((call) => call.action === 'prepare').length, 0);
  f.window.eval(source);
  await wait();
  assert.equal(f.document.querySelectorAll('.glyph-native-toolbar').length, 1);
  assert.equal(f.body.innerHTML, `${f.original} My unsent edits`);
});

test('unknown layouts keep the toolbar below the compose, never beside a quoted Send button', async (t) => {
  const f = fixture(t);
  await wait();
  const root = f.document.getElementById('compose0');
  root.querySelector('.send-controls').remove();
  const quote = f.document.createElement('div');
  quote.className = 'gmail_quote';
  quote.innerHTML = '<div role="button" aria-label="Send">Quoted content</div>';
  root.append(quote);
  await wait(300);
  const toolbar = root.querySelector('.glyph-native-toolbar');
  assert.equal(toolbar.parentElement, root);
  assert.equal(quote.querySelector('.glyph-native-toolbar'), null);
  assert.equal(f.body.innerHTML, f.original);
});

test('adds one control per compose without touching the Send button', async (t) => {
  const f = fixture(t);
  await wait(300);
  assert.equal(f.document.querySelectorAll('.glyph-native-toolbar').length, 1);
  let sent = 0;
  f.document.getElementById('send0').addEventListener('click', () => sent++);
  f.document.getElementById('send0').click();
  assert.equal(sent, 1);
  assert.equal(f.calls.filter((c) => c.action === 'prepare').length, 0);
  assert.equal(f.body.innerHTML, f.original);
});
test('adding a glyph preserves rich text and attaches its tracking pixel', async (t) => {
  const f = fixture(t);
  await wait();
  await f.add();
  assert.equal(f.body.querySelector('b').textContent, 'Hi there');
  assert.match(f.body.querySelector('img').src, /unique\.gif$/);
  assert.equal(f.body.querySelectorAll('.glyph-native-footer').length, 1);
});
test('link tracking rewrites new links and excludes quoted links', async (t) => {
  const f = fixture(t);
  await wait();
  await f.add();
  assert.match(f.body.querySelector('a').href, /\/api\/glyph\/l\//);
  assert.equal(
    f.body.querySelector('.gmail_quote a').href,
    'https://example.com/old',
  );
  assert.equal(
    [...f.body.querySelectorAll('a')].filter((link) =>
      link.href.startsWith(`${PUBLISHED_GLYPH_ORIGIN}/api/glyph/l/`),
    ).length,
    2,
  );
});
test('compose preparation sends only the intended recipient and links to the server', async (t) => {
  const f = fixture(t);
  await wait();
  await f.add();
  const preparation = f.calls.find((c) => c.action === 'prepare');
  assert.equal(preparation.data.recipientEmail, 'recipient@example.com');
  assert.equal(preparation.data.senderEmail, 'owner@example.com');
  assert.equal(preparation.data.urls.length, 2);
});
test('adding a glyph never intercepts or triggers Gmail Send', async (t) => {
  const f = fixture(t);
  await wait();
  await f.add();
  let sent = 0;
  f.document.getElementById('send0').addEventListener('click', () => sent++);
  f.document.getElementById('send0').click();
  assert.equal(sent, 1);
  assert.equal(
    f.calls.some((c) => c.action === 'send'),
    false,
  );
});
test('Remove glyph restores every original link and generated plain URL', async (t) => {
  const f = fixture(t);
  await wait();
  await f.add();
  await f.add();
  assert.equal(f.body.innerHTML, f.original);
  assert.equal(f.button().textContent, 'Add glyph');
});
test('editing retains the pixel and automatically refreshes copy without another click', async (t) => {
  const f = fixture(t);
  await wait();
  await f.add();
  f.body.append(f.document.createTextNode(' New information.'));
  f.body.dispatchEvent(new f.window.Event('input', { bubbles: true }));
  const pixel = f.body.querySelector('img').src;
  assert.ok(f.body.querySelector('.glyph-native-footer'));
  assert.match(f.body.textContent, /New information\./);
  await wait(1000);
  const preparations = f.calls.filter((c) => c.action === 'prepare');
  assert.equal(preparations.length, 2);
  assert.match(preparations[1].data.body, /New information\./);
  assert.equal(
    preparations[1].data.composeKey,
    preparations[0].data.composeKey,
  );
  assert.equal(f.body.querySelector('img').src, pixel);
  assert.equal(f.body.querySelectorAll('.glyph-native-footer').length, 1);
  assert.equal(f.button().textContent, 'Remove glyph');
});
test('rapid edits debounce and send original URLs rather than tracking redirects', async (t) => {
  const f = fixture(t);
  await wait();
  await f.add();
  for (let i = 0; i < 4; i++) {
    f.body.append(` Edit ${i}.`);
    f.body.dispatchEvent(new f.window.Event('input', { bubbles: true }));
    await wait(100);
  }
  await wait(1000);
  const preparations = f.calls.filter((c) => c.action === 'prepare');
  assert.equal(preparations.length, 2);
  assert.ok(preparations[1].data.urls.includes('https://example.com/pitch'));
  assert.equal(
    preparations[1].data.urls.some((url) => url.includes('/api/glyph/')),
    false,
  );
  assert.match(preparations[1].data.body, /Edit 3/);
});
test('new links are automatically tracked and Remove glyph preserves revised copy', async (t) => {
  const f = fixture(t);
  await wait();
  await f.add();
  const anchor = f.document.createElement('a');
  anchor.href = 'https://example.org/new';
  anchor.textContent = 'New offer';
  f.body.append(anchor);
  f.body.dispatchEvent(new f.window.Event('input', { bubbles: true }));
  await wait(1000);
  assert.ok(
    f.calls
      .filter((c) => c.action === 'prepare')[1]
      .data.urls.includes('https://example.org/new'),
  );
  assert.match(anchor.href, /\/api\/glyph\/l\//);
  await f.add();
  assert.equal(f.body.querySelector('.glyph-native-footer'), null);
  assert.match(f.body.textContent, /New offer/);
  await wait(1000);
  assert.equal(f.button().textContent, 'Add glyph');
});
test('sending immediately after editing keeps the pixel without intercepting Gmail Send', async (t) => {
  const f = fixture(t);
  await wait();
  await f.add();
  f.body.append(' Final edit.');
  f.body.dispatchEvent(new f.window.Event('input', { bubbles: true }));
  let sent = 0;
  f.document.getElementById('send0').addEventListener('click', () => {
    sent++;
    assert.ok(f.body.querySelector('img'));
  });
  f.document.getElementById('send0').click();
  assert.equal(sent, 1);
  assert.equal(
    f.calls.some((c) => c.action === 'send'),
    false,
  );
});
test('removing tracking cancels queued refreshes', async (t) => {
  const f = fixture(t);
  await wait();
  await f.add();
  f.body.append(' Edit.');
  f.body.dispatchEvent(new f.window.Event('input', { bubbles: true }));
  await f.add();
  await wait(1000);
  assert.equal(f.calls.filter((c) => c.action === 'prepare').length, 1);
  assert.equal(f.body.querySelector('.glyph-native-footer'), null);
});
test('a failed automatic refresh retains tracking and reports unsynchronized links', async (t) => {
  let preparations = 0;
  const f = fixture(t, {
    request: async (message) => {
      if (message.action === 'prepare' && ++preparations > 1)
        return { ok: false, error: 'Offline' };
    },
  });
  await wait();
  await f.add();
  f.body.append(' Edit.');
  f.body.dispatchEvent(new f.window.Event('input', { bubbles: true }));
  await wait(1000);
  assert.ok(f.body.querySelector('img'));
  assert.match(
    f.document.querySelector('.glyph-native-status').textContent,
    /could not be updated/,
  );
  assert.equal(preparations, 2);
});
test('typing during automatic preparation discards stale results and refreshes the latest copy', async (t) => {
  let preparations = 0;
  const f = fixture(t, {
    beforeResponse: async (window) => {
      if (++preparations === 2)
        window.document.getElementById('body0').append(' Newer edit.');
    },
  });
  await wait();
  await f.add();
  f.body.append(' First edit.');
  f.body.dispatchEvent(new f.window.Event('input', { bubbles: true }));
  await wait(2000);
  const requests = f.calls.filter((c) => c.action === 'prepare');
  assert.equal(requests.length, 3);
  assert.match(requests[2].data.body, /Newer edit/);
  assert.equal(f.body.querySelectorAll('.glyph-native-footer').length, 1);
  assert.equal(f.button().textContent, 'Remove glyph');
});
test('recipient changes during automatic preparation cannot reattach stale tracking', async (t) => {
  let preparations = 0;
  const f = fixture(t, {
    beforeResponse: async (window) => {
      if (++preparations === 2)
        window.document
          .getElementById('recipient0')
          .setAttribute('email', 'new@example.com');
    },
  });
  await wait();
  await f.add();
  f.body.append(' Edited.');
  f.body.dispatchEvent(new f.window.Event('input', { bubbles: true }));
  await wait(2000);
  assert.equal(f.body.querySelector('.glyph-native-footer'), null);
  assert.equal(f.button().textContent, 'Add glyph');
  assert.equal(preparations, 2);
});
test('recipient changes while reconnecting cannot silently authorize tracking for a new person', async (t) => {
  let contexts = 0;
  const f = fixture(t, {
    request: async (message, window) => {
      if (message.action === 'context' && ++contexts === 3)
        window.document
          .getElementById('recipient0')
          .setAttribute('email', 'new@example.com');
    },
  });
  await wait();
  await f.add();
  f.body.append(' Edited.');
  f.body.dispatchEvent(new f.window.Event('input', { bubbles: true }));
  await wait(2000);
  assert.equal(f.body.querySelector('.glyph-native-footer'), null);
  assert.equal(f.button().textContent, 'Add glyph');
  assert.equal(f.calls.filter((c) => c.action === 'prepare').length, 1);
});
test('replacing the whole body restores the pixel and tracks the new copy automatically', async (t) => {
  const f = fixture(t);
  await wait();
  await f.add();
  const pixel = f.body.querySelector('img').src;
  f.body.textContent = 'Replacement copy.';
  f.body.dispatchEvent(new f.window.Event('input', { bubbles: true }));
  assert.equal(f.body.querySelector('img').src, pixel);
  await wait(1000);
  assert.equal(
    f.calls.filter((c) => c.action === 'prepare')[1].data.body,
    'Replacement copy.',
  );
  assert.equal(f.body.querySelectorAll('.glyph-native-footer').length, 1);
});
test('closing a compose cancels queued automatic preparation', async (t) => {
  const f = fixture(t);
  await wait();
  await f.add();
  f.body.append(' Edit.');
  f.body.dispatchEvent(new f.window.Event('input', { bubbles: true }));
  f.document.getElementById('compose0').remove();
  await wait(1000);
  assert.equal(f.calls.filter((c) => c.action === 'prepare').length, 1);
});
test('formatting-only mutations refresh automatically without user input events', async (t) => {
  const f = fixture(t);
  await wait();
  await f.add();
  f.body.querySelector('b').replaceWith('Revised greeting');
  await wait(1400);
  assert.match(
    f.calls.filter((c) => c.action === 'prepare')[1].data.body,
    /Revised greeting/,
  );
  assert.equal(f.body.querySelectorAll('.glyph-native-footer').length, 1);
  await wait(2000);
  assert.equal(f.calls.filter((c) => c.action === 'prepare').length, 2);
});
test('a later edit recovers a failed refresh without an automatic retry loop', async (t) => {
  let preparations = 0;
  const f = fixture(t, {
    request: async (message) => {
      if (message.action === 'prepare' && ++preparations === 2)
        return { ok: false, error: 'Temporarily offline' };
    },
  });
  await wait();
  await f.add();
  const pixel = f.body.querySelector('img').src;
  f.body.append(' First change.');
  f.body.dispatchEvent(new f.window.Event('input', { bubbles: true }));
  await wait(3000);
  assert.equal(preparations, 2);
  f.body.append(' Recovered change.');
  f.body.dispatchEvent(new f.window.Event('input', { bubbles: true }));
  await wait(1500);
  assert.equal(preparations, 3);
  assert.equal(f.body.querySelector('img').src, pixel);
  assert.match(
    f.document.querySelector('.glyph-native-status').textContent,
    /ready/i,
  );
  assert.match(
    f.calls.filter((c) => c.action === 'prepare')[2].data.body,
    /Recovered change/,
  );
});
test('automatic copy refresh stays within its compose window', async (t) => {
  const f = fixture(t, { two: true });
  await wait();
  await f.add();
  const otherButton = f.document.querySelector(
    '#compose1 .glyph-native-toolbar button',
  );
  otherButton.click();
  await wait();
  const otherBody = f.document.getElementById('body1');
  const unchanged = otherBody.innerHTML;
  const preparations = f.calls.filter((c) => c.action === 'prepare');
  assert.notEqual(
    preparations[0].data.composeKey,
    preparations[1].data.composeKey,
  );
  f.body.append(' Only the first draft changes.');
  f.body.dispatchEvent(new f.window.Event('input', { bubbles: true }));
  await wait(1500);
  const refreshed = f.calls.filter((c) => c.action === 'prepare');
  assert.equal(refreshed.length, 3);
  assert.equal(refreshed[2].data.composeKey, preparations[0].data.composeKey);
  assert.equal(otherBody.innerHTML, unchanged);
  assert.equal(otherButton.textContent, 'Remove glyph');
});
test('recipient mutation invalidates the attached recipient-specific glyph', async (t) => {
  const f = fixture(t);
  await wait();
  await f.add();
  const recipient = f.document.getElementById('recipient0');
  recipient.setAttribute('email', 'different@example.com');
  // Gmail changes recipient chip child nodes as it replaces the chip.
  recipient.textContent = 'Different recipient';
  await wait(320);
  assert.equal(f.body.querySelector('.glyph-native-footer'), null);
});
test('multiple To recipients prepare one shared message without sending', async (t) => {
  const f = fixture(t);
  await wait();
  const chip = f.document.createElement('div');
  chip.setAttribute('email', 'second@example.com');
  f.document.getElementById('compose0').append(chip);
  await f.add();
  const preparation = f.calls.find((c) => c.action === 'prepare');
  assert.deepEqual(
    [...preparation.data.toEmails],
    ['recipient@example.com', 'second@example.com'],
  );
  assert.deepEqual([...preparation.data.ccEmails], []);
  assert.deepEqual([...preparation.data.bccEmails], []);
  assert.equal(f.body.querySelectorAll('.glyph-native-footer').length, 1);
});

test('Cc and Bcc chips keep their roles, and moving a chip invalidates the glyph', async (t) => {
  const f = fixture(t);
  await wait();
  const root = f.document.getElementById('compose0');
  const cc = f.document.createElement('div'),
    bcc = f.document.createElement('div');
  cc.setAttribute('data-name', 'cc');
  bcc.setAttribute('aria-label', 'Bcc recipients');
  cc.innerHTML = '<span email="cc@example.com"></span>';
  bcc.innerHTML = '<span data-hovercard-id="hidden@example.com"></span>';
  root.append(cc, bcc);
  await f.add();
  const preparation = f.calls.find((c) => c.action === 'prepare');
  assert.deepEqual([...preparation.data.ccEmails], ['cc@example.com']);
  assert.deepEqual([...preparation.data.bccEmails], ['hidden@example.com']);
  assert.equal(f.body.querySelectorAll('.glyph-native-footer').length, 1);
  cc.append(bcc.firstElementChild);
  await wait(320);
  assert.equal(f.body.querySelector('.glyph-native-footer'), null);
});
test('a mismatched Gmail account cannot prepare tracking', async (t) => {
  const f = fixture(t, { email: 'other@example.com' });
  await wait();
  await f.add();
  assert.equal(
    f.calls.some((c) => c.action === 'prepare'),
    false,
  );
  assert.equal(f.body.innerHTML, f.original);
});
test('backend errors do not alter or send the draft', async (t) => {
  const f = fixture(t, { fail: true });
  await wait();
  await f.add();
  assert.equal(f.body.innerHTML, f.original);
  assert.match(
    f.document.querySelector('.glyph-native-status').textContent,
    /Connection unavailable/,
  );
});
test('edits during preparation cannot receive stale tracking material', async (t) => {
  const f = fixture(t, {
    beforeResponse: async (window) => {
      window.document
        .getElementById('body0')
        .append(' Changed during request.');
    },
  });
  await wait();
  await f.add();
  assert.equal(f.body.querySelector('.glyph-native-footer'), null);
  assert.match(f.body.textContent, /Changed during request/);
  assert.match(
    f.document.querySelector('.glyph-native-status').textContent,
    /draft changed/,
  );
});
test('click-only tracking has a verification marker and no pixel', async (t) => {
  const f = fixture(t);
  await wait();
  const opens = f.document.querySelector('.glyph-native-toolbar input');
  opens.checked = false;
  opens.dispatchEvent(new f.window.Event('change'));
  await f.add();
  assert.equal(f.body.querySelector('img'), null);
  assert.ok(f.body.querySelector('.glyph-native-footer a[href*="?glyph="]'));
});
test('independent compose windows never share tracking state', async (t) => {
  const f = fixture(t, { two: true });
  await wait();
  await f.add();
  assert.equal(f.document.querySelectorAll('.glyph-native-toolbar').length, 2);
  assert.ok(f.body.querySelector('.glyph-native-footer'));
  assert.equal(
    f.document.getElementById('body1').querySelector('.glyph-native-footer'),
    null,
  );
});
test('a last-moment recipient change removes tracking before Gmail Send runs', async (t) => {
  const f = fixture(t);
  await wait();
  await f.add();
  f.document
    .getElementById('recipient0')
    .setAttribute('email', 'new@example.com');
  let sent = false;
  f.document.getElementById('send0').addEventListener('click', () => {
    sent = true;
    assert.equal(f.body.querySelector('.glyph-native-footer'), null);
    assert.equal(f.body.querySelector('a').href, 'https://example.com/pitch');
  });
  f.document.getElementById('send0').click();
  assert.equal(sent, true);
});
test("subject change invalidates tracking synchronously for Gmail's send shortcut", async (t) => {
  const f = fixture(t);
  await wait();
  await f.add();
  f.document.querySelector('input[name="subjectbox"]').value =
    'Changed subject';
  const event = new f.window.KeyboardEvent('keydown', {
    key: 'Enter',
    ctrlKey: true,
    bubbles: true,
    cancelable: true,
  });
  f.body.dispatchEvent(event);
  assert.equal(event.defaultPrevented, false);
  assert.equal(f.body.querySelector('.glyph-native-footer'), null);
});
test('a Cc-only message prepares without inventing a To recipient', async (t) => {
  const f = fixture(t);
  await wait();
  const wrapper = f.document.createElement('div');
  wrapper.setAttribute('data-name', 'cc');
  f.document.getElementById('recipient0').replaceWith(wrapper);
  wrapper.innerHTML = '<div email="recipient@example.com"></div>';
  await f.add();
  const preparation = f.calls.find((c) => c.action === 'prepare');
  assert.deepEqual([...preparation.data.toEmails], []);
  assert.deepEqual([...preparation.data.ccEmails], ['recipient@example.com']);
  assert.equal(f.body.querySelectorAll('.glyph-native-footer').length, 1);
});

test('duplicate recipients across roles fail safely without changing the body', async (t) => {
  const f = fixture(t);
  await wait();
  const to = f.document.createElement('div');
  to.setAttribute('data-name', 'to');
  const originalRecipient = f.document.getElementById('recipient0');
  originalRecipient.replaceWith(to);
  to.append(originalRecipient);
  const cc = f.document.createElement('div');
  cc.setAttribute('data-name', 'cc');
  cc.innerHTML = '<span email="recipient@example.com"></span>';
  f.document.getElementById('compose0').append(cc);
  await f.add();
  assert.equal(
    f.calls.some((call) => call.action === 'prepare'),
    false,
  );
  assert.equal(f.body.innerHTML, f.original);
  assert.match(
    f.document.querySelector('.glyph-native-status').textContent,
    /duplicate addresses/,
  );
});

test('collapsed recipient summaries do not turn Bcc into an extra To', async (t) => {
  const f = fixture(t);
  await wait();
  const summary = f.document.createElement('span');
  summary.setAttribute('email', 'hidden@example.com');
  const field = f.document.createElement('input');
  field.name = 'bcc';
  field.type = 'hidden';
  field.value = 'hidden@example.com';
  f.document.getElementById('compose0').append(summary, field);
  await f.add();
  const preparation = f.calls.find((call) => call.action === 'prepare');
  assert.deepEqual([...preparation.data.toEmails], ['recipient@example.com']);
  assert.deepEqual([...preparation.data.bccEmails], ['hidden@example.com']);
});
test('invalidating a generated link preserves edited text and custom URLs', async (t) => {
  const f = fixture(t);
  await wait();
  await f.add();
  const links = [...f.body.querySelectorAll('a[href*="/api/glyph/l/"]')];
  links[0].href = 'https://example.org/new';
  links[1].textContent = "User's revised label";
  f.body.dispatchEvent(new f.window.Event('input', { bubbles: true }));
  assert.equal(f.body.querySelector('a').href, 'https://example.org/new');
  assert.ok(f.body.textContent.includes("User's revised label"));
});
