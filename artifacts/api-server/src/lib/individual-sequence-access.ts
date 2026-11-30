import { clerkClient } from '@clerk/express';
import { hasSalesforceAdminAccess } from './salesforce-access';
import { withinDeadline } from './alert-policy';
import {
  IndividualSequenceError,
  INDIVIDUAL_REVIEWER_EMAIL,
} from './individual-sequence-policy';

async function reviewerIdentity(ownerId: string) {
  try {
    return await withinDeadline(
      Promise.all([
        clerkClient.users.getUser(ownerId),
        hasSalesforceAdminAccess(ownerId),
      ]),
      8_000,
    );
  } catch {
    throw new IndividualSequenceError(
      503,
      'Reviewer identity verification is temporarily unavailable. No approval was made.',
    );
  }
}
export async function requireIndividualReviewer(ownerId: string) {
  const [user, integrationAccess] = await reviewerIdentity(ownerId);
  if (
    !user.emailAddresses.some(
      (email) =>
        email.verification?.status === 'verified' &&
        email.emailAddress.trim().toLowerCase() === INDIVIDUAL_REVIEWER_EMAIL,
    )
  )
    throw new IndividualSequenceError(
      403,
      'Only the designated verified sequence reviewer can access individual drafts.',
    );
  if (!integrationAccess)
    throw new IndividualSequenceError(
      403,
      'Salesforce integration access is required.',
    );
}
