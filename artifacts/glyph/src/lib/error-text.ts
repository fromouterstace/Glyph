function responseErrorMessage(data: unknown) {
  const d = data as Record<string, unknown> | null | undefined;
  return (
    (d && typeof d === 'object' && (d.error || d.message || d.detail)) ||
    undefined
  );
}

export function errorText(err: unknown): string {
  const e = err as { status?: number; data?: unknown; message?: string } | null;
  const msg = responseErrorMessage(e?.data);
  if (e?.status === 401) return 'Sign in to do that.';
  if (e?.status === 403)
    return typeof msg === 'string'
      ? msg
      : 'Connect your own Gmail account from the Gmail page to send.';
  if (typeof msg === 'string') return msg;
  return e?.message ?? 'Something went wrong.';
}
