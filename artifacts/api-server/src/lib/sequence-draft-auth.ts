import { clerkClient } from '@clerk/express';
import { hasSalesforceAdminAccess } from './salesforce-access';

export const SEQUENCE_DRAFT_REVIEWER_EMAIL = 'stacy@frevana.com';

export class SequenceDraftError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function requireSequenceDraftReviewer(userId: string) {
  let user;
  try {
    user = await clerkClient.users.getUser(userId);
  } catch {
    throw new SequenceDraftError(
      503,
      'The sequence reviewer identity could not be verified.',
    );
  }
  const reviewer = user.emailAddresses.some(
    (address) =>
      address.verification?.status === 'verified' &&
      address.emailAddress.toLowerCase() === SEQUENCE_DRAFT_REVIEWER_EMAIL,
  );
  if (!reviewer)
    throw new SequenceDraftError(
      403,
      'Only the designated, verified sequence reviewer can access these drafts.',
    );
  if (!(await hasSalesforceAdminAccess(userId)))
    throw new SequenceDraftError(
      403,
      'Salesforce administrator access is required for individual sequences.',
    );
}
