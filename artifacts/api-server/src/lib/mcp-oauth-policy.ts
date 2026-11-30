function hasUrlExtras(url: URL) {
  return Boolean(url.username || url.password || url.search || url.hash);
}

function isLoopbackCallback(url: URL) {
  return (
    url.protocol === 'http:' &&
    ['localhost', '127.0.0.1'].includes(url.hostname) &&
    url.pathname === '/callback'
  );
}

export function isAllowedMcpRedirectUri(value: string) {
  try {
    const url = new URL(value);
    if (hasUrlExtras(url)) return false;
    if (
      url.protocol === 'https:' &&
      url.hostname === 'claude.ai' &&
      url.port === '' &&
      url.pathname === '/api/mcp/auth_callback'
    ) {
      return true;
    }
    return isLoopbackCallback(url);
  } catch {
    return false;
  }
}

export function mcpRedirectUriMatches(actual: string, registered: string) {
  if (!isAllowedMcpRedirectUri(actual)) return false;
  if (!isAllowedMcpRedirectUri(registered)) return false;
  if (actual === registered) return true;
  try {
    const given = new URL(actual);
    const expected = new URL(registered);
    return (
      isLoopbackCallback(given) &&
      isLoopbackCallback(expected) &&
      given.hostname === expected.hostname
    );
  } catch {
    return false;
  }
}
