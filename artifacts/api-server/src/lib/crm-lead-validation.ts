import { z } from 'zod';
import { CreateCrmLeadBody } from '@workspace/api-zod';
import { opportunityStages } from './crm-policy';
import { mailboxAddresses } from './native-verification';

export type LeadInput = z.infer<typeof CreateCrmLeadBody>;

export class LeadInputError extends Error {
  constructor(
    readonly status: 400 | 409,
    message: string,
  ) {
    super(message);
  }
}

// Match the database's canonical identity boundary, while rejecting control
// characters that cannot be safely reused in email headers or PostgreSQL text.
const emailPattern = /^[^\s@<>\p{Cc}]+@[^\s@<>\p{Cc}]+\.[^\s@<>\p{Cc}]+$/u;
const controls = /\p{Cc}/u;

export function normalizeLead(input: unknown): LeadInput {
  const parsed = CreateCrmLeadBody.strict().safeParse(input);
  if (!parsed.success)
    throw new LeadInputError(
      400,
      'Check the lead fields and their length limits.',
    );
  const value = {
    ...parsed.data,
    firstName: parsed.data.firstName.trim(),
    lastName: parsed.data.lastName.trim(),
    email: parsed.data.email.trim().toLowerCase(),
  };
  if (
    !emailPattern.test(value.email) ||
    mailboxAddresses(value.email)[0] !== value.email
  )
    throw new LeadInputError(
      400,
      'Enter one valid email address, such as name@company.com.',
    );
  if (
    controls.test(value.firstName + value.lastName) ||
    value.notes.includes('\0')
  )
    throw new LeadInputError(
      400,
      'Names and notes contain unsupported control characters.',
    );
  if (value.stage && opportunityStages.has(value.stage))
    throw new LeadInputError(
      400,
      'Choose a lead stage. Move the saved lead to Opportunities separately.',
    );
  return value;
}
