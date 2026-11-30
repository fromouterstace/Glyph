export function isAllowedMcpRedirectUri(value: string) {
  try {
    const url = new URL(value);
    if (url.username || url.password || url.search || url.hash) return false;
    if (
      url.protocol === 'https:' &&
      url.hostname === 'claude.ai' &&
      url.port === '' &&
      url.pathname === '/api/mcp/auth_callback'
    ) {
      return true;
    }
    return (
      url.protocol === 'http:' &&
      (url.hostname === 'localhost' || url.hostname === '127.0.0.1') &&
      url.pathname === '/callback'
    );
  } catch {
    return false;
  }
}

export function mcpRedirectUriMatches(actual: string, registered: string) {
  if (actual === registered) return true;
  try {
    const given = new URL(actual);
    const expected = new URL(registered);
    return (
      given.protocol === 'http:' &&
      expected.protocol === 'http:' &&
      (given.hostname === 'localhost' || given.hostname === '127.0.0.1') &&
      given.hostname === expected.hostname &&
      given.pathname === expected.pathname &&
      given.search === expected.search &&
      !given.username &&
      !given.password &&
      !given.hash &&
      !expected.username &&
      !expected.password &&
      !expected.hash
    );
  } catch {
    return false;
  }
}
