export function mcpAuthorizationUrl(target: string, origin: string) {
  try {
    const url = new URL(target, origin);
    if (
      url.origin !== origin ||
      url.pathname !== '/authorize' ||
      url.hash ||
      url.username ||
      url.password
    ) {
      return null;
    }
    return url.href;
  } catch {
    return null;
  }
}

export function visitMcpAuthorization(path: string) {
  window.location.assign(path);
}

export function safeAuthReturnPath(search: string, origin: string) {
  const candidate = new URLSearchParams(search).get('redirect_url');
  if (
    !candidate ||
    candidate.length > 5_000 ||
    !candidate.startsWith('/') ||
    candidate.startsWith('//')
  ) {
    return null;
  }
  try {
    const target = new URL(candidate, origin);
    if (
      target.origin !== origin ||
      target.pathname !== '/authorize' ||
      target.hash ||
      target.username ||
      target.password
    ) {
      return null;
    }
    return `${target.pathname}${target.search}`;
  } catch {
    return null;
  }
}
