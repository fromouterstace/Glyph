(() => {
  const emailPattern = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

  function normalizeEmail(value) {
    const address = String(value || '').trim();
    return emailPattern.test(address) ? address.toLowerCase() : null;
  }

  function normalizeRecipients(groups) {
    return {
      toEmails: [...new Set(groups.toEmails)].sort(),
      ccEmails: [...new Set(groups.ccEmails)].sort(),
      bccEmails: [...new Set(groups.bccEmails)].sort(),
    };
  }

  function validateRecipients(groups) {
    const all = Object.values(groups).flat();
    if (!all.length || all.length > 100)
      throw new Error('Use between 1 and 100 To, Cc or Bcc recipients.');
    if (new Set(all).size !== all.length)
      throw new Error('Remove duplicate addresses across To, Cc and Bcc.');
    return all[0];
  }

  function identitySnapshot({ recipients, subject, from, opens, clicks }) {
    return JSON.stringify({ to: recipients, subject, from, opens, clicks });
  }

  function copySnapshot(identity, text, links, footer) {
    return JSON.stringify({ ...identity, text, links, footer });
  }

  globalThis.GlyphComposePolicy = {
    normalizeEmail,
    normalizeRecipients,
    validateRecipients,
    identitySnapshot,
    copySnapshot,
  };
})();
