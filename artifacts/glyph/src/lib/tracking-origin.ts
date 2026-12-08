/** Deployment configuration, verified using the publishing service. Not activity data. */
export const PUBLISHED_GLYPH_ORIGIN = 'https://glyph.rocks';

export function extensionConnectionOrigin(currentOrigin: string): string {
  const url = new URL(currentOrigin);
  // Setup must agree with the extension's single-origin permission policy,
  // including when this page is opened on an older deployment alias.
  return url.origin === PUBLISHED_GLYPH_ORIGIN
    ? url.origin
    : PUBLISHED_GLYPH_ORIGIN;
}

/** Match server policy: never send tracking to a preview or another database. */
function permittedTrackingHost(hostname: string) {
  return (
    !hostname.endsWith('.replit.dev') &&
    hostname !== 'localhost' &&
    !hostname.endsWith('.localhost') &&
    hostname !== '127.0.0.1'
  );
}

export function validTrackingOrigin(
  value: string,
  currentOrigin?: string,
): boolean {
  if (!value.trim()) return true;
  try {
    const url = new URL(value.trim());
    return (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      url.pathname === '/' &&
      !url.search &&
      !url.hash &&
      permittedTrackingHost(url.hostname) &&
      (!currentOrigin || url.origin === new URL(currentOrigin).origin)
    );
  } catch {
    return false;
  }
}

export function isPreview(origin: string = globalThis.location?.origin ?? '') {
  return !validTrackingOrigin(origin, origin);
}
