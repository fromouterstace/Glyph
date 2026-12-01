const apiRootPrefixes = [
  '/authorize',
  '/token',
  '/register',
  '/revoke',
  '/.well-known/oauth-authorization-server',
  '/.well-known/oauth-protected-resource',
];

export function isApiProxyRoute(path) {
  const pathname = new URL(path, 'http://localhost').pathname;
  return (
    pathname.startsWith('/api/') ||
    apiRootPrefixes.some(
      (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
    )
  );
}
