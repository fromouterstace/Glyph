import { z } from 'zod';
import { readSalesforceResource } from './salesforce-provider';
import { SalesforceError } from './salesforce-error';

export const SALESFORCE_EXPECTED_ORGANIZATION = '00Diw000005QdyvEAC';
export const SALESFORCE_EXPECTED_HOST = 'connect-flow-3312.my.salesforce.com';
export const SALESFORCE_CHECK_INTERVAL_MS = 3_600_000;
const identity = z.object({
  organization_id: z.string().regex(/^00D[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?$/),
  user_id: z.string().regex(/^005[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?$/),
  urls: z.object({ rest: z.string().url() }),
});
export type SalesforceCheckResult = {
  status: 'not_run' | 'deferred' | 'failed' | 'verified';
  reason: string;
  checkedAt?: string;
  nextAttemptAt?: string;
};

/** One read per hour per checker; the shared transport also enforces durable quota holds. */
export function createSalesforceConnectionCheck({
  read = readSalesforceResource,
  now = Date.now,
} = {}) {
  let nextAttempt = 0;
  let pending = false;
  return async (enabled = false): Promise<SalesforceCheckResult> => {
    if (!enabled)
      return { status: 'not_run', reason: 'explicit_opt_in_required' };
    if (pending || now() < nextAttempt)
      return {
        status: 'deferred',
        reason: pending ? 'check_in_progress' : 'check_interval',
        nextAttemptAt: new Date(nextAttempt).toISOString(),
      };
    pending = true;
    nextAttempt = now() + SALESFORCE_CHECK_INTERVAL_MS;
    const checkedAt = new Date(now()).toISOString();
    try {
      const data = identity.parse(await read('/services/oauth2/userinfo'));
      const rest = new URL(data.urls.rest);
      if (
        data.organization_id.slice(0, 15) !==
          SALESFORCE_EXPECTED_ORGANIZATION.slice(0, 15) ||
        rest.protocol !== 'https:' ||
        rest.host !== SALESFORCE_EXPECTED_HOST ||
        rest.username ||
        rest.password
      )
        return {
          status: 'failed',
          reason: 'connection_target_mismatch',
          checkedAt,
        };
      return {
        status: 'verified',
        reason: 'organization_and_domain_match',
        checkedAt,
      };
    } catch (error) {
      return connectionFailure(error, checkedAt, (retryMs) => {
        nextAttempt = Math.max(nextAttempt, now() + retryMs);
        return new Date(nextAttempt).toISOString();
      });
    } finally {
      pending = false;
    }
  };
}

function connectionFailure(
  error: unknown,
  checkedAt: string,
  defer: (retryMs: number) => string,
): SalesforceCheckResult {
  if (error instanceof SalesforceError && error.code === 'rate_limited')
    return {
      status: 'deferred',
      reason: 'rate_limited',
      checkedAt,
      nextAttemptAt: defer(
        Number.isFinite(error.retryAfter)
          ? Math.max(1, error.retryAfter) * 1000
          : SALESFORCE_CHECK_INTERVAL_MS,
      ),
    };
  const reason =
    error instanceof SalesforceError &&
    ['connection_redirected', 'access_denied'].includes(error.code)
      ? error.code
      : 'connection_unverified';
  return { status: 'failed', reason, checkedAt };
}
