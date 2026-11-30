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
