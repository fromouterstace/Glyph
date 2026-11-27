import { clerkClient } from '@clerk/express';
import { isSystemAdmin } from './system-admin';
import { withinDeadline } from './alert-policy';

// The connector is shared by the app, not an individual user's OAuth grant.
export function hasSalesforceAdminAccess(ownerId: string) {
  return withinDeadline(
    isSystemAdmin(
      ownerId,
      process.env.GLYPH_ADMIN_EMAILS,
      (id) => clerkClient.users.getUser(id),
      process.env.GLYPH_ADMIN_EXISTING_USERS_BEFORE,
    ),
    5000,
  );
}
