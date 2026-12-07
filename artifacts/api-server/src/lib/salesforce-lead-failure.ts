import type { Request, Response } from 'express';
import {
  SalesforceError,
  SALESFORCE_REDIRECT_MESSAGE,
} from './salesforce-error';
import { logSafeError } from './logger';

const messages: Record<string, string> = {
  connection_redirected: SALESFORCE_REDIRECT_MESSAGE,
  access_denied:
    'Salesforce denied access. Check the native connection and permissions.',
  request_rejected:
    'Salesforce rejected the Lead query. Check the configured readable fields.',
  connection_changed:
    'The Salesforce connection changed. Refresh the Lead selection.',
  mirror_unavailable:
    'No Salesforce Lead mirror is available yet. An administrator must complete a mirror sync in Settings.',
};

export function respondToSalesforceQuota(res: Response, error: unknown) {
  if (!(error instanceof SalesforceError) || error.code !== 'rate_limited')
    return false;
  const seconds = Number.isFinite(error.retryAfter)
    ? Math.max(1, Math.ceil(error.retryAfter))
    : 60;
  res
    .set('Retry-After', String(seconds))
    .status(429)
    .json({
      error: `Salesforce API quota cooldown is active. Try again in ${seconds} seconds. This is the next permitted attempt, not a guaranteed recovery time. Saved Lead browsing remains available in the sequence wizard. No recipients were enrolled or emails sent by this request.`,
      code: 'rate_limited',
      retryAfterSeconds: seconds,
    });
  return true;
}

export function respondToLeadSearchFailure(
  req: Request,
  res: Response,
  error: unknown,
) {
  const code = error instanceof SalesforceError ? error.code : '';
  // Never log arbitrary error codes, provider messages, SOQL or Lead values.
  const reason =
    code === 'rate_limited'
      ? code
      : Object.hasOwn(messages, code)
        ? code
        : 'unavailable';
  req.log.warn(
    { operation: 'salesforce_lead_search', reason },
    'Salesforce Lead lookup failed',
  );
  if (respondToSalesforceQuota(res, error)) return;
  logSafeError(req.log, error, 'Salesforce Lead lookup failed safely');
  res.status(503).json({
    error:
      messages[reason] ??
      'Salesforce Leads are temporarily unavailable. No enrollment or sending was attempted.',
    code: reason,
  });
}
