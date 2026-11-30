import type { SequenceStep } from '@workspace/api-zod';
import {
  PersonalizationError,
  renderSequenceSteps,
  type SequenceFields,
} from './sequence-personalization';
import { SequenceError } from './sequences';

type LeadCopy = {
  firstName: string;
  lastName: string;
  email: string;
  company: string;
  salesforceFields?: Record<string, string | null>;
};
export const salesforceSequenceFields = (lead: LeadCopy): SequenceFields => ({
  firstName: lead.firstName,
  lastName: lead.lastName,
  fullName: [lead.firstName, lead.lastName].filter(Boolean).join(' '),
  company: lead.company,
  email: lead.email,
  salesforce: lead.salesforceFields,
});
export function salesforceFieldsByEmail(
  leads: LeadCopy[],
  steps: SequenceStep[],
) {
  const result = new Map<string, SequenceFields>();
  try {
    for (const lead of leads) {
      const fields = salesforceSequenceFields(lead);
      const previous = result.get(lead.email);
      if (
        previous &&
        JSON.stringify(renderSequenceSteps(steps, previous)) !==
          JSON.stringify(renderSequenceSteps(steps, fields))
      )
        throw new SequenceError(
          409,
          'Selected Salesforce records share an email but have different personalized copy. Select one record for that address.',
          'duplicate_recipient',
        );
      result.set(lead.email, fields);
    }
  } catch (error) {
    if (error instanceof PersonalizationError)
      throw new SequenceError(409, error.message, 'personalization');
    throw error;
  }
  return result;
}
