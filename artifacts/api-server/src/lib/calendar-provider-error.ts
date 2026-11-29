import { z } from 'zod';
import { GmailAuthorizationError } from './gmail-oauth-config';

const googleFailure = z.object({
  error: z.object({
    errors: z.array(z.object({ reason: z.string() })).optional(),
    details: z.array(z.object({ reason: z.string().optional() })).optional(),
  }),
});

type CalendarFailureKind =
  | 'api_disabled'
  | 'scope_rejected'
  | 'rate_limited'
  | 'authorization_rejected'
  | 'provider_rejected';

export class CalendarProviderError extends GmailAuthorizationError {
  constructor(
    message: string,
    status: number,
    public readonly providerStatus: number,
    public readonly providerReason: string,
    public readonly failureKind: CalendarFailureKind,
  ) {
    super(message, status);
    this.name = 'CalendarProviderError';
  }
}

/** Read only machine reasons. Never reflect Google's body, token or account data. */
async function calendarFailureReasons(response: Response) {
  const parsed = googleFailure.safeParse(
    await response.json().catch(() => null),
  );
  return parsed.success
    ? [
        ...(parsed.data.error.errors ?? []).map((error) => error.reason),
        ...(parsed.data.error.details ?? []).map((detail) => detail.reason),
      ].filter((reason): reason is string => !!reason)
    : [];
}

export async function calendarProviderFailure(
  response: Response,
  operation: 'availability' | 'booking' = 'availability',
) {
  const reasons = await calendarFailureReasons(response);
  const knownReasons = new Set([
    'accessNotConfigured',
    'SERVICE_DISABLED',
    'API_DISABLED',
    'insufficientPermissions',
    'ACCESS_TOKEN_SCOPE_INSUFFICIENT',
    'rateLimitExceeded',
    'userRateLimitExceeded',
    'quotaExceeded',
    'dailyLimitExceeded',
    'RATE_LIMIT_EXCEEDED',
    'authError',
    'forbidden',
    'PERMISSION_DENIED',
    'backendError',
    'internalError',
  ]);
  const reason =
    reasons.find((value) => knownReasons.has(value)) ?? 'unclassified';
  const has = (...values: string[]) =>
    reasons.some((item) => values.includes(item));
  const failure = (
    message: string,
    status: number,
    kind: CalendarFailureKind,
  ) =>
    new CalendarProviderError(message, status, response.status, reason, kind);
  if (has('accessNotConfigured', 'SERVICE_DISABLED', 'API_DISABLED'))
    return failure(
      'Google Calendar API is disabled for the app’s Google Cloud project. The app administrator must enable Google Calendar API, then retry. Reconnecting alone will not fix this.',
      503,
      'api_disabled',
    );
  if (has('insufficientPermissions', 'ACCESS_TOKEN_SCOPE_INSUFFICIENT'))
    return failure(
      operation === 'booking'
        ? 'Google did not grant Calendar event access. Choose Enable booking links and approve Calendar event access.'
        : 'Google did not grant usable Calendar free/busy permission. Choose Reconnect Calendar and approve Calendar availability access.',
      409,
      'scope_rejected',
    );
  if (
    response.status === 429 ||
    has(
      'rateLimitExceeded',
      'userRateLimitExceeded',
      'quotaExceeded',
      'dailyLimitExceeded',
      'RATE_LIMIT_EXCEEDED',
    )
  )
    return failure(
      'Google is limiting Calendar requests. Wait a moment, then try Find times again.',
      429,
      'rate_limited',
    );
  if (response.status === 401)
    return failure(
      'Google rejected Calendar authorization. Choose Reconnect Calendar to renew access. Your saved Gmail connection has not been removed.',
      409,
      'authorization_rejected',
    );
  return failure(
    response.status === 403
      ? 'Google rejected the Calendar free/busy request. Reconnect Calendar; if it persists, the app administrator must check Calendar API setup and Google Workspace access policy.'
      : 'Google Calendar could not check availability. Try again.',
    502,
    'provider_rejected',
  );
}
