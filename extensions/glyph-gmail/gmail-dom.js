(() => {
  const editorSelector =
    '[contenteditable="true"][role="textbox"], [contenteditable="true"][g_editable="true"]';
  const sendSelector =
    '[role="button"][data-tooltip^="Send"], [role="button"][aria-label^="Send"], button[aria-label^="Send"]';
  const { normalizeEmail, normalizeRecipients } = globalThis.GlyphComposePolicy;

  function recipientRole(el, root) {
    for (let node = el; node && node !== root; node = node.parentElement) {
      const label = (
        node.getAttribute('name') ||
        node.getAttribute('data-name') ||
        node.getAttribute('data-recipient-type') ||
        node.getAttribute('aria-label') ||
        ''
      )
        .trim()
        .toLowerCase();
      for (const role of ['to', 'cc', 'bcc'])
        if (label === role || label.startsWith(`${role} `)) return role;
      if (node.tagName === 'TR') {
        const fields = [
          ...node.querySelectorAll(
            'input[name="to"], input[name="cc"], input[name="bcc"]',
          ),
        ];
        const roles = new Set(fields.map((field) => field.name));
        if (roles.size === 1) return fields[0].name;
      }
    }
    return null;
  }

  function recipients(root, body) {
    const groups = {
      toEmails: new Set(),
      ccEmails: new Set(),
      bccEmails: new Set(),
    };
    const roleKeys = { to: 'toEmails', cc: 'ccEmails', bcc: 'bccEmails' };
    const unclassified = new Set();
    for (const el of root.querySelectorAll(
      '[email], [data-recipient-id], [data-hovercard-id], input[name="to"], input[name="cc"], input[name="bcc"], input[role="combobox"][aria-label]',
    )) {
      if (
        body.contains(el) ||
        el.closest('.glyph-native-toolbar, [name="from"], [data-name="from"]')
      )
        continue;
      const email = normalizeEmail(
        el.getAttribute('email') ||
          el.getAttribute('data-recipient-id') ||
          el.getAttribute('data-hovercard-id') ||
          el.value,
      );
      if (email) {
        const role = recipientRole(el, root);
        if (role) groups[roleKeys[role]].add(email);
        else unclassified.add(email);
      }
    }
    // Collapsed Gmail summaries repeat chips without their original roles.
    // Named fields/role containers take precedence over those summary chips.
    for (const email of unclassified)
      if (!Object.values(groups).some((addresses) => addresses.has(email)))
        groups.toEmails.add(email);
    return normalizeRecipients({
      toEmails: [...groups.toEmails],
      ccEmails: [...groups.ccEmails],
      bccEmails: [...groups.bccEmails],
    });
  }

  function sender(root) {
    const from = root.querySelector('input[name="from"], select[name="from"]');
    if (from?.value) {
      const match = from.value.match(/[^\s<>]+@[^\s<>]+/);
      if (match) return normalizeEmail(match[0]);
    }
    for (const el of document.querySelectorAll(
      'a[href*="SignOutOptions"], [aria-label*="Google Account"], [data-tooltip*="@"]',
    )) {
      const label = [
        el.getAttribute('aria-label'),
        el.getAttribute('data-tooltip'),
        el.getAttribute('title'),
      ].join(' ');
      const match = label.match(
        /[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}/i,
      );
      if (match) return normalizeEmail(match[0]);
    }
    return null;
  }

  function subject(root) {
    return (
      root.querySelector('input[name="subjectbox"]')?.value?.trim() ||
      document.querySelector('h2.hP')?.textContent?.trim() ||
      ''
    );
  }

  function cleanClone(body) {
    const clone = body.cloneNode(true);
    clone
      .querySelectorAll('.glyph-native-footer, .glyph-native-toolbar')
      .forEach((el) => el.remove());
    return clone;
  }

  function linkCandidates(body) {
    const result = new Set();
    for (const a of body.querySelectorAll('a[href]')) {
      if (a.closest('.gmail_quote, .glyph-native-footer')) continue;
      if (/^https?:\/\//i.test(a.href) && !/\/api\/glyph\//.test(a.href))
        result.add(a.href);
    }
    const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      if (node.parentElement?.closest('a, .gmail_quote, .glyph-native-footer'))
        continue;
      for (const match of node.textContent.matchAll(/https?:\/\/[^\s<>"']+/g)) {
        const url = match[0].replace(/[.,;!?)\]]+$/, '');
        if (!/\/api\/glyph\//.test(url)) result.add(url);
      }
    }
    return [...result].slice(0, 100);
  }

  function composeEditors(root) {
    const editors = [...root.querySelectorAll(editorSelector)].filter(
      (node) => !node.closest('.gmail_quote, .glyph-native-toolbar'),
    );
    // Gmail marks the message body with g_editable. Other editable boxes in a
    // compose, such as Gemini's "Describe your change" prompt, are not the
    // outgoing message and must not make the compose look ambiguous.
    const bodies = editors.filter(
      (node) => node.getAttribute('g_editable') === 'true',
    );
    return bodies.length ? bodies : editors;
  }

  function composeRoot(body) {
    const candidates = [];
    for (let node = body.parentElement; node; node = node.parentElement) {
      if (
        node.matches('.M9, [role="dialog"], form, .AD, .ip') &&
        !node.closest('[contenteditable="true"], [g_editable="true"]') &&
        composeEditors(node).length === 1
      )
        candidates.push(node);
    }
    return (
      candidates.find((node) => node.querySelector(sendSelector)) ||
      candidates[0]
    );
  }

  function messageRoot(body) {
    const root = composeRoot(body);
    if (!root || !composeEditors(root).includes(body)) return null;
    if (
      !body.hasAttribute('g_editable') &&
      !root.querySelector('input[name="subjectbox"]')
    )
      return null;
    return root;
  }

  function safeToolbarParent(parent, body) {
    return (
      parent &&
      !body.contains(parent) &&
      !parent.contains(body) &&
      !parent.closest('[contenteditable="true"], [g_editable="true"]') &&
      !['TABLE', 'TBODY', 'THEAD', 'TFOOT', 'TR'].includes(parent.tagName)
    );
  }

  function placeBeforeActionTable({ body, root, toolbar }, send) {
    const table = send?.closest('table');
    if (
      table &&
      root.contains(table) &&
      !table.contains(body) &&
      !table.parentElement.closest(
        '[contenteditable="true"], [g_editable="true"]',
      )
    ) {
      if (
        toolbar.parentElement !== table.parentElement ||
        toolbar.nextElementSibling !== table
      )
        table.before(toolbar);
      return true;
    }
    return false;
  }

  function placeToolbar(state) {
    const { body, toolbar } = state;
    const root = composeRoot(body) || state.root;
    state.root = root;
    const send = [...root.querySelectorAll(sendSelector)].find(
      (node) =>
        !node.closest(
          '.glyph-native-toolbar, .gmail_quote, [contenteditable="true"], [g_editable="true"]',
        ),
    );
    if (placeBeforeActionTable(state, send)) return;
    const parent = send?.closest('.btC') || send?.parentElement;
    const safeParent = safeToolbarParent(parent, body);
    if (safeParent) {
      if (
        toolbar.parentElement !== parent ||
        parent.firstElementChild !== toolbar
      )
        parent.prepend(toolbar);
    } else if (!root.closest('[contenteditable="true"], [g_editable="true"]')) {
      if (toolbar.parentElement !== root) root.append(toolbar);
    }
  }

  globalThis.GlyphGmailDom = {
    editorSelector,
    recipients,
    sender,
    subject,
    cleanClone,
    linkCandidates,
    composeEditors,
    composeRoot,
    messageRoot,
    placeToolbar,
  };
})();
