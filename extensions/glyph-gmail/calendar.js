// Calendar controls stay outside the message. Only explicit booking-link
// insertion writes links into the current Gmail draft.
(() => {
  const node = (tag, className, text) => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  };
  const button = (text, className) => {
    const element = node('button', className, text);
    element.type = 'button';
    return element;
  };
  function field(title, values) {
    const label = node('label', 'glyph-calendar-field');
    const input = document.createElement(values ? 'select' : 'input');
    if (values)
      for (const [value, text] of values) {
        const option = node('option', '', text);
        option.value = value;
        input.append(option);
      }
    else {
      input.type = 'date';
      const now = new Date();
      input.value = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    }
    label.append(node('span', '', title), input);
    return { label, input };
  }
  function panel(controls, toolbar) {
    const toggle = button('Insert availability', 'glyph-calendar-toggle');
    toggle.setAttribute('aria-expanded', 'false');
    const box = node('section', 'glyph-native-calendar');
    box.hidden = true;
    box.setAttribute('aria-label', 'Calendar availability');
    const intro = node('p', 'glyph-calendar-description');
    const custom = button('Custom hours', 'glyph-calendar-secondary');
    const connect = button('Reconnect Calendar', 'glyph-calendar-secondary');
    const enable = button('Enable booking links', 'glyph-calendar-secondary');
    const refresh = button('Refresh access', 'glyph-calendar-secondary');
    const actions = node('div', 'glyph-calendar-actions');
    actions.append(custom, connect, enable, refresh);
    enable.hidden = true;
    const start = field('Starting date');
    const days = field(
      'Search range',
      [3, 5, 7, 10, 14].map((n) => [String(n), `${n} days`]),
    );
    days.input.value = '7';
    const duration = field(
      'Meeting length',
      [15, 30, 45, 60, 90, 120].map((n) => [String(n), `${n} min`]),
    );
    const fields = node('div', 'glyph-calendar-fields');
    fields.append(start.label, days.label, duration.label);
    const find = button('Find times', 'glyph-calendar-find');
    find.disabled = true;
    const status = node('p', 'glyph-calendar-status');
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    const results = node('div', 'glyph-calendar-results');
    const insert = button('Insert selected times', 'glyph-calendar-insert');
    insert.hidden = true;
    box.append(intro, actions, fields, find, status, results, insert);
    controls.append(toggle);
    toolbar.append(box);
    return {
      toggle,
      box,
      intro,
      custom,
      connect,
      enable,
      refresh,
      start: start.input,
      days: days.input,
      duration: duration.input,
      find,
      status,
      results,
      insert,
    };
  }
  function displaySlot(slot, timezone) {
    const start = new Intl.DateTimeFormat(undefined, {
      timeZone: timezone,
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(slot.start));
    const end = new Intl.DateTimeFormat(undefined, {
      timeZone: timezone,
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(slot.end));
    return `${start}–${end}`;
  }
  function validateResult(value) {
    new Intl.DateTimeFormat(undefined, { timeZone: value?.timezone }).format();
    if (
      typeof value?.timezone !== 'string' ||
      !Array.isArray(value.slots) ||
      value.slots.length > 30 ||
      value.slots.some(
        (slot) =>
          !Number.isFinite(Date.parse(slot?.start)) ||
          !Number.isFinite(Date.parse(slot?.end)) ||
          Date.parse(slot.end) <= Date.parse(slot.start),
      )
    )
      throw new Error('Glyph returned invalid availability. Try again.');
    return value;
  }
  function safeBookingUrl(bookingUrl) {
    const url = new URL(bookingUrl);
    if (
      url.origin !== 'https://glyph.rocks' ||
      !/^\/book\/[A-Za-z0-9_-]{43}$/.test(url.pathname)
    )
      throw new Error('Glyph returned an untrusted booking link.');
    return url;
  }
  function appendTimes(body, slots, timezone, bookingUrl) {
    const url = safeBookingUrl(bookingUrl);
    const block = node('div', 'glyph-availability-text');
    block.append(node('div', '', `Choose one of these times (${timezone}):`));
    for (const slot of slots) {
      const line = node('div');
      const link = node(
        'a',
        '',
        `${displaySlot(slot, timezone)} — Book this time`,
      );
      const href = new URL(url);
      href.searchParams.set('slot', slot.start);
      link.href = href.toString();
      line.append(document.createTextNode('• '), link);
      block.append(line);
    }
    block.append(
      node(
        'div',
        '',
        'The meeting is booked and the invitation is sent only after you confirm your name and email. This link expires in 30 days.',
      ),
    );
    const quote = body.querySelector('.gmail_quote');
    if (quote) quote.before(block);
    else body.append(block);
    body.dispatchEvent(new Event('input', { bubbles: true }));
    body.focus();
  }
  function attach({
    controls,
    toolbar,
    body,
    request,
    sender,
    isCurrent,
    beforeInsert,
    onUnavailable,
  }) {
    const ui = panel(controls, toolbar);
    ui.box.addEventListener('click', (event) => event.stopPropagation());
    let alive = true,
      revision = 0,
      inserting = false,
      prefs,
      result;
    const selected = new Set();
    const current = () => alive && isCurrent() && !ui.box.hidden;
    const message = (text, error = false) => {
      ui.status.textContent = text;
      ui.status.classList.toggle('glyph-native-error', error);
    };
    const fail = (error) => {
      if (!alive) return;
      message(
        error.message || 'Calendar availability could not be loaded.',
        true,
      );
      if (error.name === 'GlyphExtensionUnavailable') onUnavailable(error);
    };
    const verifyAccount = () => {
      const from = sender();
      if (!from || from !== prefs?.email?.toLowerCase())
        throw new Error(
          'Open Gmail with the same account connected to Glyph before sharing availability.',
        );
    };
    const clearResults = () => {
      result = null;
      selected.clear();
      ui.results.replaceChildren();
      ui.insert.hidden = true;
    };
    const updateInsert = () => {
      ui.insert.disabled =
        inserting || !selected.size || !prefs?.bookingConnected;
      ui.insert.textContent = inserting
        ? 'Creating booking links…'
        : !prefs?.bookingConnected
          ? 'Enable booking links first'
          : selected.size
            ? `Insert booking links (${selected.size})`
            : 'Select at least one time';
      for (const check of ui.results.querySelectorAll('input'))
        check.disabled = inserting;
    };
    const selectionMessage = () => {
      message(
        selected.size
          ? `${selected.size} of 5 times selected · ${result.timezone}. Click Insert booking links to add them to this draft.`
          : 'No times selected. Check at least one time to create booking links.',
      );
    };
    const renderResults = () => {
      for (const slot of result.slots) {
        const label = node('label', 'glyph-calendar-slot');
        const check = document.createElement('input');
        check.type = 'checkbox';
        check.checked = selected.has(slot.start);
        check.addEventListener('change', () => {
          if (inserting) {
            check.checked = selected.has(slot.start);
            return;
          }
          if (check.checked && selected.size < 5) selected.add(slot.start);
          else selected.delete(slot.start);
          check.checked = selected.has(slot.start);
          updateInsert();
          selectionMessage();
        });
        label.append(
          check,
          document.createTextNode(displaySlot(slot, result.timezone)),
        );
        ui.results.append(label);
      }
      ui.insert.hidden = !result.slots.length;
      updateInsert();
    };
    const load = async () => {
      const epoch = ++revision;
      clearResults();
      ui.find.disabled = true;
      message('Checking Calendar permission…');
      try {
        const value = await request('calendarAvailability');
        if (!current() || epoch !== revision) return;
        prefs = value;
        if (prefs.email) verifyAccount();
        ui.intro.textContent = `Uses your saved custom hours · ${prefs.timezone}. Only busy ranges are checked, not event details.`;
        ui.duration.value = String(prefs.slotMinutes);
        ui.connect.textContent = prefs.calendarConnected
          ? 'Reconnect Calendar'
          : 'Approve Calendar access';
        ui.enable.hidden = !prefs.calendarConnected || prefs.bookingConnected;
        ui.insert.textContent = prefs.bookingConnected
          ? 'Insert booking links'
          : 'Enable booking links first';
        ui.find.disabled = !prefs.calendarConnected;
        message(
          !prefs.calendarConnected
            ? 'Approve Calendar access first, then reopen this panel.'
            : prefs.bookingConnected
              ? 'Choose times. A recipient must confirm before an invite is created.'
              : 'Free/busy works. Enable booking links to let recipients book.',
        );
      } catch (error) {
        if (current() && epoch === revision) fail(error);
      }
    };
    const find = async () => {
      if (!current() || !prefs?.calendarConnected) return;
      const epoch = ++revision;
      clearResults();
      ui.find.disabled = true;
      message('Checking open times…');
      try {
        verifyAccount();
        const value = await request('calendarSlots', {
          startDate: ui.start.value,
          days: Number(ui.days.value),
          durationMinutes: Number(ui.duration.value),
        });
        if (!current() || epoch !== revision) return;
        verifyAccount();
        result = validateResult(value);
        for (const slot of result.slots.slice(0, 3)) selected.add(slot.start);
        renderResults();
        if (result.slots.length) selectionMessage();
        else
          message(
            'No open times found. Try another range or edit Custom hours.',
          );
      } catch (error) {
        if (current() && epoch === revision) fail(error);
      } finally {
        if (current() && epoch === revision) ui.find.disabled = false;
      }
    };
    ui.toggle.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      ui.box.hidden = !ui.box.hidden;
      ui.toggle.setAttribute('aria-expanded', String(!ui.box.hidden));
      revision++;
      if (!ui.box.hidden) void load();
    });
    ui.find.addEventListener('click', () => void find());
    for (const field of [ui.start, ui.days, ui.duration])
      field.addEventListener('change', () => {
        revision++;
        clearResults();
        ui.find.disabled = !prefs?.calendarConnected;
        message(
          'Search again to use the changed date range or meeting length.',
        );
      });
    ui.insert.addEventListener('click', async () => {
      if (!current() || !result || !selected.size || inserting) return;
      const epoch = revision;
      const timezone = result.timezone;
      try {
        verifyAccount();
        if (!prefs?.bookingConnected)
          throw new Error('Enable booking links before inserting times.');
        inserting = true;
        updateInsert();
        message('Creating secure booking links…');
        const selectedSlots = result.slots.filter((slot) =>
          selected.has(slot.start),
        );
        const offer = await request('calendarBookingOffer', {
          startDate: ui.start.value,
          days: Number(ui.days.value),
          durationMinutes: Number(ui.duration.value),
          slots: selectedSlots,
        });
        if (!current() || epoch !== revision) return;
        verifyAccount();
        safeBookingUrl(offer.bookingUrl);
        beforeInsert();
        appendTimes(body, selectedSlots, timezone, offer.bookingUrl);
        clearResults();
        message(
          'Availability added to this draft. Review it and use Gmail’s own Send.',
        );
      } catch (error) {
        if (current() && epoch === revision) fail(error);
      } finally {
        inserting = false;
        if (alive) updateInsert();
      }
    });
    for (const [element, action] of [
      [ui.custom, 'calendarSettings'],
      [ui.connect, 'calendarConnect'],
    ])
      element.addEventListener('click', async () => {
        element.disabled = true;
        try {
          await request(action);
          if (current())
            message(
              'Complete setup in the new tab, then reopen Insert availability.',
            );
        } catch (error) {
          if (current()) fail(error);
        } finally {
          if (alive) element.disabled = false;
        }
      });
    ui.enable.addEventListener('click', async () => {
      ui.enable.disabled = true;
      try {
        await request('calendarConnect', { purpose: 'booking' });
        if (current())
          message(
            'Complete Google permission in the new tab, then use Refresh access.',
          );
      } catch (error) {
        if (current()) fail(error);
      } finally {
        if (alive) ui.enable.disabled = false;
      }
    });
    ui.refresh.addEventListener('click', () => void load());
    return {
      disable() {
        revision++;
        ui.toggle.disabled = true;
        ui.box.hidden = true;
      },
      dispose() {
        alive = false;
        revision++;
        ui.toggle.remove();
        ui.box.remove();
      },
    };
  }
  globalThis.GlyphCalendar = Object.freeze({ attach });
})();
