/** OAuth must not start inside an embedded preview or another framed page. */
export function isEmbeddedAuthWindow(
  current: Pick<Window, 'self' | 'top'> = window,
): boolean {
  try {
    return current.self !== current.top;
  } catch {
    // A blocked cross-origin frame inspection is not a top-level context.
    return true;
  }
}
