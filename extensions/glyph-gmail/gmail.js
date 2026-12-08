(() => {
  // DOM events cross extension isolated-world lifetimes; global references may
  // not survive Chrome invalidating the previous extension context.
  const retireEvent = 'glyph:compose-retire';
  document.dispatchEvent(new Event(retireEvent));
  globalThis.glyphCompose?.dispose();
  const gmailDom = globalThis.GlyphGmailDom;
  const tracking = globalThis.GlyphGmailTracking;
  const composeLifecycle = globalThis.GlyphGmailLifecycle;
  const {
    identity,
    snapshot,
    restore,
    rewriteLinks,
    preparationData,
    acceptPreparation,
    createFooter,
    showRecovery: showTrackingRecovery,
    preparationFailed: handlePreparationFailure,
  } = tracking;
  const legacyToolbars = document.querySelectorAll('.glyph-native-toolbar');
  if (legacyToolbars.length) {
    // Pre-handoff extensions cannot safely surrender their in-memory tracking
    // state. Do not guess original URLs or remove the user's rich text.
    for (const toolbar of legacyToolbars) {
      for (const button of toolbar.querySelectorAll(
        'button:not(.glyph-native-recovery)',
      ))
        button.disabled = true;
      const status = toolbar.querySelector('.glyph-native-status');
      if (status)
        status.textContent =
          'An older Glyph script is still open. Wait until Gmail saves your draft, then reload Gmail once to finish updating.';
      const recovery = toolbar.querySelector('.glyph-native-recovery');
      if (recovery) recovery.hidden = false;
    }
    return;
  }
  let disposed = false;
  const cleanups = new Set();
  const listen = (target, event, handler, options) => {
    target.addEventListener(event, handler, options);
    const cleanup = () => {
      target.removeEventListener(event, handler, options);
      cleanups.delete(cleanup);
    };
    cleanups.add(cleanup);
    return cleanup;
  };
  const states = new WeakMap();
  const live = new Set();
  const request = async (action, data) => {
    const result = await globalThis.glyphMessaging.send({
      channel: 'glyph:background',
      action,
      data,
    });
    if (!result?.ok)
      throw new Error(
        result?.error || 'Glyph extension disconnected. Reload Gmail.',
      );
    return result.data;
  };
  const showRecovery = (
    state,
    error = globalThis.glyphMessaging.unavailable(),
  ) =>
    showTrackingRecovery(state, error, {
      isDisposed: () => disposed,
      setStatus,
    });
  const preparationFailed = (state, error) =>
    handlePreparationFailure(state, error, {
      isDisposed: () => disposed,
      setStatus,
      showRecovery,
    });
  function connectionFailed(state, error) {
    if (disposed) return;
    state.connected = false;
    state.button.textContent = 'Connect Glyph';
    state.opens.disabled = true;
    state.clicks.disabled = true;
    if (error.name === 'GlyphExtensionUnavailable') showRecovery(state, error);
    else {
      state.button.disabled = false;
      setStatus(
        state,
        error.message ===
          'Click the Glyph extension and connect your app first.'
          ? 'Not connected. Click Connect Glyph to open setup.'
          : error.message || 'Connect Glyph to enable tracking.',
        true,
      );
    }
  }
  async function openConnectionSetup(state) {
    state.button.disabled = true;
    try {
      // The user may have finished authorization in another tab since the
      // toolbar loaded. Recheck without preparing or changing the draft.
      try {
        const { settings } = await request('context');
        if (disposed) return;
        state.connected = true;
        state.opens.checked = settings.defaultTrackOpens;
        state.clicks.checked = settings.defaultTrackClicks;
        state.opens.disabled = false;
        state.clicks.disabled = false;
        state.button.textContent = 'Add glyph';
        setStatus(
          state,
          'Connected. Click Add glyph to enable tracking for this draft.',
        );
        return;
      } catch (error) {
        if (error.name === 'GlyphExtensionUnavailable') throw error;
      }
      await request('setup');
      if (!disposed)
        setStatus(
          state,
          'Click Connect Glyph in the setup tab, approve access, then sign in and connect Gmail on the Glyph tab.',
        );
    } catch (error) {
      connectionFailed(state, error);
    } finally {
      if (!disposed && !state.disconnected) state.button.disabled = false;
    }
  }
  const { sender } = gmailDom;
  function scheduleRefresh(state) {
    clearTimeout(state.refreshTimer);
    state.refreshTimer = setTimeout(() => {
      if (
        disposed ||
        state.disconnected ||
        !state.body.isConnected ||
        !state.attached
      )
        return;
      if (state.busy) return scheduleRefresh(state);
      void apply(state, true);
    }, 600);
  }
  function checkDraft(state) {
    if (!state.attached) return;
    if (state.identity !== identity(state)) {
      clearTimeout(state.refreshTimer);
      restore(state);
      setStatus(
        state,
        'Recipients, subject or tracking changed — add glyph again.',
      );
    } else if (!state.busy) {
      if (!state.body.querySelector('.glyph-native-footer') && state.footer) {
        state.body.append(state.footer.cloneNode(true));
        state.body.dispatchEvent(new Event('input', { bubbles: true }));
      }
      const changed = snapshot(state);
      if (state.snapshot === changed || state.pendingSnapshot === changed)
        return;
      state.pendingSnapshot = changed;
      setStatus(state, 'Glyph stays on · updating edited copy…');
      scheduleRefresh(state);
    }
  }
  function setStatus(state, text, error = false) {
    state.status.textContent = text;
    state.status.classList.toggle('glyph-native-error', error);
  }
  async function apply(state, refreshing = false) {
    if (disposed || state.busy || state.disconnected) return;
    if (state.attached && !refreshing) {
      restore(state);
      setStatus(state, 'Glyph removed. Gmail Send is unchanged.');
      state.body.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    state.busy = true;
    state.button.disabled = true;
    try {
      await prepareAndAttach(state, refreshing);
    } catch (error) {
      if (refreshing && !state.attached) return;
      if (refreshing && error.name !== 'GlyphExtensionUnavailable')
        setStatus(
          state,
          'Glyph is still attached, but edited links could not be updated. Check your connection and edit again to retry.',
          true,
        );
      else preparationFailed(state, error);
    } finally {
      state.busy = false;
      state.button.disabled = !!state.disconnected;
    }
  }

  async function prepareAndAttach(state, refreshing) {
    setStatus(state, 'Preparing glyph…');
    let ctx;
    try {
      ctx = await request('context');
    } catch (error) {
      if (refreshing) throw error;
      connectionFailed(state, error);
      return;
    }
    if (refreshing) {
      checkDraft(state);
      if (!state.attached) return;
    }
    const before = snapshot(state);
    const response = await request('prepare', preparationData(state, ctx));
    if (
      !acceptPreparation(state, before, refreshing, {
        isDisposed: () => disposed,
        checkDraft,
        scheduleRefresh,
      })
    )
      return;
    if (refreshing) restore(state);
    rewriteLinks(state, response.links);
    const footer = createFooter(response);
    state.body.append(footer);
    state.footer = footer.cloneNode(true);
    // Inform Gmail that the draft changed; do not replace its editor contents,
    // dispatch a Send click, or intercept any keyboard shortcuts.
    state.body.dispatchEvent(new Event('input', { bubbles: true }));
    state.attached = true;
    state.snapshot = snapshot(state);
    state.identity = identity(state);
    state.button.textContent = 'Remove glyph';
    setStatus(state, 'Glyph ready · shared message signals · use Gmail Send');
  }
  const { editorSelector, messageRoot, placeToolbar } = gmailDom;
  function attach(body, root) {
    const handlers = [];
    const on = (...args) => handlers.push(listen(...args));
    const toolbar = document.createElement('div');
    toolbar.className = 'glyph-native-toolbar';
    toolbar.setAttribute('contenteditable', 'false');
    toolbar.setAttribute('role', 'group');
    toolbar.setAttribute('aria-label', 'Glyph tracking controls');
    const controls = document.createElement('div');
    controls.className = 'glyph-native-controls';
    toolbar.append(controls);
    const brand = document.createElement('strong');
    brand.textContent = 'glyph';
    controls.append(brand);
    const check = (text) => {
      const label = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = true;
      input.disabled = true;
      label.append(input, document.createTextNode(text));
      controls.append(label);
      return input;
    };
    const opens = check('Pixel loads'),
      clicks = check('Links');
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = 'Checking…';
    button.disabled = true;
    const status = document.createElement('span');
    const recovery = document.createElement('button');
    recovery.type = 'button';
    recovery.textContent = 'Reload Gmail';
    recovery.className = 'glyph-native-recovery';
    recovery.hidden = true;
    recovery.title = 'Wait until Gmail saves this draft, then reload the page.';
    on(recovery, 'click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      window.location.reload();
    });
    status.className = 'glyph-native-status';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    controls.append(button, recovery);
    toolbar.append(status);
    const info = document.createElement('details');
    info.className = 'glyph-native-info';
    const summary = document.createElement('summary');
    summary.textContent = 'Info';
    summary.title = 'About Glyph tracking';
    const caveat = document.createElement('p');
    caveat.textContent =
      'Shared messages have aggregate signals, not individual read receipts. Proxies, scanners and forwarding can affect attribution.';
    info.append(summary, caveat);
    controls.append(info);
    const state = {
      body,
      root,
      toolbar,
      button,
      status,
      opens,
      clicks,
      changes: [],
      composeKey: crypto.randomUUID(),
      busy: false,
      attached: false,
      recovery,
      disconnected: false,
      connected: false,
      handlers,
    };
    state.calendar = globalThis.GlyphCalendar.attach({
      controls,
      toolbar,
      body,
      request,
      sender: () => sender(state.root),
      isCurrent: () => !disposed && !state.disconnected && body.isConnected,
      beforeInsert: () => {
        if (state.busy)
          throw new Error(
            'Wait for Glyph to finish preparing this draft, then insert availability.',
          );
      },
      onUnavailable: (error) => showRecovery(state, error),
    });
    handlers.push(() => state.calendar.dispose());
    placeToolbar(state);
    states.set(body, state);
    live.add(state);
    on(button, 'click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (!state.connected && !state.disconnected) {
        void openConnectionSetup(state);
        return;
      }
      void apply(state);
    });
    for (const input of [opens, clicks])
      on(input, 'change', () => {
        if (disposed) return;
        if (state.attached) {
          restore(state);
          setStatus(state, 'Tracking changed — add glyph again.');
        }
      });
    on(body, 'input', () => {
      if (disposed) return;
      checkDraft(state);
    });
    request('context')
      .then(({ settings }) => {
        if (
          !disposed &&
          !state.disconnected &&
          !state.attached &&
          !state.busy
        ) {
          opens.checked = settings.defaultTrackOpens;
          clicks.checked = settings.defaultTrackClicks;
          state.connected = true;
          opens.disabled = false;
          clicks.disabled = false;
          state.button.disabled = false;
          state.button.textContent = 'Add glyph';
        }
      })
      .catch((error) => {
        connectionFailed(state, error);
      });
  }
  function scan() {
    if (disposed) return;
    for (const state of live) {
      if (!state.body.isConnected) {
        for (const cleanup of state.handlers) cleanup();
        state.toolbar.remove();
        states.delete(state.body);
        live.delete(state);
        continue;
      }
      placeToolbar(state);
      if (!globalThis.glyphMessaging.available()) {
        showRecovery(state);
        continue;
      }
      checkDraft(state);
    }
    for (const body of document.querySelectorAll(editorSelector)) {
      if (
        states.has(body) ||
        body.closest('.glyph-native-toolbar, .gmail_quote')
      )
        continue;
      const root = messageRoot(body);
      if (root) attach(body, root);
    }
  }
  const lifecycle = composeLifecycle.start({
    document,
    cleanups,
    live,
    listen,
    isDisposed: () => disposed,
    setDisposed: (value) => {
      disposed = value;
    },
    restore,
    showRecovery,
    checkDraft,
    scan,
    retireEvent,
  });
  globalThis.glyphCompose = lifecycle;
  scan();
})();
