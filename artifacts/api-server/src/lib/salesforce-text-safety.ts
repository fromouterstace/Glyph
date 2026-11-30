import { formatSalesforceValue } from './salesforce-field-metadata';
import { SalesforceError } from './salesforce-provider';
import { SequenceError } from './sequences';

/**
 * Names every selected Salesforce value that cannot be placed safely in email,
 * so the user can repair or deselect all affected records in one pass.
 * Values themselves are never echoed or logged.
 */
export class SalesforceTextError extends SequenceError {
  constructor(public readonly values: string[]) {
    const shown = values.slice(0, 10).join(', ');
    const more = values.length > 10 ? `, and ${values.length - 10} more` : '';
    const plural = values.length !== 1;
    super(
      409,
      `Nothing was enrolled. ${values.length} selected Salesforce value${plural ? 's' : ''} used by this sequence contain${plural ? '' : 's'} corrupted or hidden characters, often from a CSV imported with the wrong text encoding (for example “â” where “—” belongs): ${shown}${more}. Fix ${plural ? 'these values' : 'this value'} in Salesforce or deselect ${plural ? 'those records' : 'that record'}, then try again.`,
      'salesforce_text',
    );
  }
}

/** Format one value, recording (rather than throwing) an email-unsafe value. */
export function collectSafeValue(
  value: unknown,
  label: string,
  field: string,
  unsafe: string[],
): string | null {
  try {
    return formatSalesforceValue(value);
  } catch (error) {
    if (
      !(error instanceof SalesforceError) ||
      error.code !== 'field_value_not_email_safe'
    )
      throw error;
    unsafe.push(`${label} (${field})`);
    return null;
  }
}

export function recordLabel(record: {
  id: string;
  company?: string;
  firstName?: string;
  lastName?: string;
}) {
  return (
    record.company ||
    [record.firstName, record.lastName].filter(Boolean).join(' ') ||
    record.id
  );
}
