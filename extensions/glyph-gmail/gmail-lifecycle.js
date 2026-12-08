(() => {
  function start({
    document,
    cleanups,
    live,
    listen,
    isDisposed,
    setDisposed,
    restore,
    showRecovery,
    checkDraft,
    scan,
    retireEvent,
  }) {
    function invalidateChanged() {
      if (!globalThis.glyphMessaging.available()) {
        for (const state of live) showRecovery(state);
        return;
      }
      for (const state of live) {
        const wasAttached = state.attached;
        checkDraft(state);
        if (wasAttached && !state.attached)
          state.body.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }

    for (const event of ['click', 'keydown', 'input', 'change'])
      listen(document, event, invalidateChanged, true);

    let queued = false;
    const observer = new MutationObserver(() => {
      if (queued) return;
      queued = true;
      setTimeout(() => {
        queued = false;
        if (!isDisposed()) scan();
      }, 250);
    });
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: [
        'email',
        'data-recipient-id',
        'href',
        'src',
        'role',
        'contenteditable',
        'g_editable',
      ],
    });

    function dispose() {
      if (isDisposed()) return;
      setDisposed(true);
      observer.disconnect();
      for (const cleanup of [...cleanups]) cleanup();
      for (const state of live) {
        if (state.attached) {
          restore(state);
          state.body.dispatchEvent(new Event('input', { bubbles: true }));
        }
        state.toolbar.remove();
      }
      live.clear();
    }

    listen(document, retireEvent, dispose);
    return { dispose };
  }

  globalThis.GlyphGmailLifecycle = { start };
})();
