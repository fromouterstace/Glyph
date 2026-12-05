export class SalesforceError extends Error {
  constructor(
    public code: string,
    public retryAfter = 60,
  ) {
    super(`Salesforce: ${code}`);
  }
}
