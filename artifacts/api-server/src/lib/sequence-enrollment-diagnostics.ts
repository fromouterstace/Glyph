import type { Logger } from 'pino';
import { SequenceError } from './sequences';
import { SalesforceError } from './salesforce-provider';

// Fixed classifications only: no error messages, provider data, or recipient copy.
export function logEnrollmentRejection(
  target: Logger,
  error: unknown,
  source: 'salesforce_leads' | 'salesforce_report',
) {
  const category =
    error instanceof SequenceError
      ? error.reason
      : error instanceof SalesforceError
        ? salesforceCategory(error.code)
        : 'unknown';
  target.warn({ source, category }, 'Sequence enrollment rejected');
}

function salesforceCategory(code: string) {
  switch (code) {
    case 'field_not_readable':
      return 'salesforce_field_access';
    case 'report_membership_changed':
      return 'salesforce_report_changed';
    case 'organization_changed':
    case 'connection_changed':
      return 'salesforce_connection_changed';
    case 'selected_lead_missing':
    case 'selected_lead_ineligible':
      return 'salesforce_selection_changed';
    case 'access_denied':
      return 'salesforce_access';
    default:
      return 'salesforce_validation';
  }
}
