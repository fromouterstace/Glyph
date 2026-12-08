(() => {
  const policy = globalThis.GlyphComposePolicy;
  const gmailDom = globalThis.GlyphGmailDom;

  function identity(state) {
    return policy.identitySnapshot({
      recipients: gmailDom.recipients(state.root, state.body),
      subject: gmailDom.subject(state.root),
      from: gmailDom.sender(state.root),
      opens: state.opens.checked,
      clicks: state.clicks.checked,
    });
  }

  function snapshot(state) {
    const clone = gmailDom.cleanClone(state.body);
    return policy.copySnapshot(
      JSON.parse(identity(state)),
      clone.textContent,
      [...clone.querySelectorAll('a[href]')].map((anchor) =>
        anchor.getAttribute('href'),
      ),
      state.body.querySelector('.glyph-native-footer')?.innerHTML || null,
    );
  }

  function originalCopy(state) {
    const clone = gmailDom.cleanClone(state.body);
    const originals = new Map(
      state.changes.map((change) => [
        change.trackingUrl,
        change.href || change.anchor.textContent,
      ]),
    );
    for (const anchor of clone.querySelectorAll('a[href]')) {
      const original = originals.get(anchor.href);
      if (original) anchor.href = original;
    }
    return clone;
  }

  function restore(state) {
    clearTimeout(state.refreshTimer);
    state.body
      .querySelectorAll('.glyph-native-footer')
      .forEach((element) => element.remove());
    for (const change of state.changes) {
      if (!change.anchor.isConnected) continue;
      if (change.anchor.href !== change.trackingUrl) continue;
      if (change.generated)
        change.anchor.replaceWith(...change.anchor.childNodes);
      else change.anchor.setAttribute('href', change.href);
    }
    state.changes = [];
    state.pendingSnapshot = null;
    state.attached = false;
    state.button.textContent = 'Add glyph';
  }

  function rewriteLinks(state, links) {
    const byUrl = new Map(links.map((link) => [link.url, link.trackingUrl]));
    for (const anchor of state.body.querySelectorAll('a[href]')) {
      if (
        anchor.closest('.gmail_quote, .glyph-native-footer') ||
        !byUrl.has(anchor.href)
      )
        continue;
      state.changes.push({
        anchor,
        href: anchor.getAttribute('href'),
        generated: false,
        trackingUrl: byUrl.get(anchor.href),
      });
      anchor.href = byUrl.get(anchor.href);
    }
    const walker = document.createTreeWalker(state.body, NodeFilter.SHOW_TEXT);
    const nodes = [];
    let node;
    while ((node = walker.nextNode())) {
      if (!node.parentElement?.closest('a, .gmail_quote, .glyph-native-footer'))
        nodes.push(node);
    }
    for (const text of nodes) {
      const matches = [
        ...text.textContent.matchAll(/https?:\/\/[^\s<>"']+/g),
      ].filter((match) => byUrl.has(match[0].replace(/[.,;!?)\]]+$/, '')));
      if (!matches.length) continue;
      const fragment = document.createDocumentFragment();
      let end = 0;
      for (const match of matches) {
        const url = match[0].replace(/[.,;!?)\]]+$/, '');
        fragment.append(
          document.createTextNode(text.textContent.slice(end, match.index)),
        );
        const anchor = document.createElement('a');
        anchor.href = byUrl.get(url);
        anchor.textContent = url;
        fragment.append(anchor);
        state.changes.push({
          anchor,
          generated: true,
          href: url,
          trackingUrl: byUrl.get(url),
        });
        end = match.index + url.length;
      }
      fragment.append(document.createTextNode(text.textContent.slice(end)));
      text.replaceWith(fragment);
    }
  }

  function preparationData(state, ctx) {
    const groups = gmailDom.recipients(state.root, state.body);
    const from = gmailDom.sender(state.root);
    if (!from)
      throw new Error(
        'Cannot verify the active Gmail account. Open Gmail with the connected account.',
      );
    if (from !== ctx.email.toLowerCase())
      throw new Error(`Switch Gmail to ${ctx.email} before adding a glyph.`);
    const primary = policy.validateRecipients(groups);
    const title = gmailDom.subject(state.root);
    const copy = originalCopy(state);
    const text = copy.textContent.trim();
    if (!title || !text)
      throw new Error('Add a subject and message before adding a glyph.');
    if (!state.opens.checked && !state.clicks.checked)
      throw new Error('Enable open or link tracking.');
    return {
      composeKey: state.composeKey,
      recipientEmail: primary,
      ...groups,
      recipientName: '',
      senderEmail: from,
      subject: title,
      body: text,
      trackOpens: state.opens.checked,
      trackClicks: state.clicks.checked,
      urls: gmailDom.linkCandidates(copy),
    };
  }

  function acceptPreparation(state, before, refreshing, lifecycle) {
    if (state.disconnected || !globalThis.glyphMessaging.available())
      throw globalThis.glyphMessaging.unavailable();
    if (lifecycle.isDisposed() || !state.body.isConnected) return false;
    if (before === snapshot(state)) return true;
    if (!refreshing)
      throw new Error(
        'The draft changed while preparing. Click Add glyph again.',
      );
    lifecycle.checkDraft(state);
    if (state.attached) lifecycle.scheduleRefresh(state);
    return false;
  }

  function createFooter(response) {
    const footer = document.createElement('div');
    footer.className = 'glyph-native-footer';
    footer.style.cssText =
      'margin-top:20px;font:11px Arial,sans-serif;color:#777';
    const marker = document.createElement('a');
    marker.href = response.markerUrl;
    marker.textContent = 'Sent with Glyph';
    marker.style.color = '#777';
    footer.append(
      marker,
      document.createTextNode(' · Engagement tracking enabled'),
    );
    if (response.pixelUrl) {
      const img = document.createElement('img');
      img.src = response.pixelUrl;
      img.width = 1;
      img.height = 1;
      img.alt = '';
      img.style.cssText = 'border:0;width:1px;height:1px';
      footer.append(img);
    }
    return footer;
  }

  function showRecovery(state, error, lifecycle) {
    if (state.disconnected || lifecycle.isDisposed()) return;
    state.disconnected = true;
    if (state.attached) {
      restore(state);
      state.body.dispatchEvent(new Event('input', { bubbles: true }));
    }
    state.button.disabled = true;
    state.calendar?.disable();
    state.opens.disabled = true;
    state.clicks.disabled = true;
    state.recovery.hidden = false;
    lifecycle.setStatus(state, error.message, true);
  }

  function preparationFailed(state, error, lifecycle) {
    if (lifecycle.isDisposed()) return;
    if (state.changes.length) restore(state);
    if (error.name === 'GlyphExtensionUnavailable')
      showRecovery(state, error, lifecycle);
    else
      lifecycle.setStatus(
        state,
        error.message ||
          'Unable to prepare tracking. Your email has not been sent.',
        true,
      );
  }

  globalThis.GlyphGmailTracking = {
    identity,
    snapshot,
    originalCopy,
    restore,
    rewriteLinks,
    preparationData,
    acceptPreparation,
    createFooter,
    showRecovery,
    preparationFailed,
  };
})();
