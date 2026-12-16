export class SalesforceError extends Error {
  constructor(
    public code: string,
    public retryAfter = 60,
  ) {
    super(`Salesforce: ${code}`);
  }
}

export const SALESFORCE_REDIRECT_MESSAGE =
  'Salesforce redirected the connection instead of serving the API request. Reconnect the managed Salesforce integration using https://connect-flow-3312.my.salesforce.com, then verify it. A submitted write may already have acted; refresh its history before retrying.';

export function salesforceErrorMessage(error: SalesforceError) {
  return error.code === 'connection_redirected'
    ? SALESFORCE_REDIRECT_MESSAGE
    : `Salesforce unavailable (${error.code}).`;
}
