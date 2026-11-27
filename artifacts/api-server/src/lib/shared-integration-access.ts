import { clerkClient } from '@clerk/express';
import { withinDeadline } from './alert-policy';
import { isSystemAdmin } from './system-admin';

// Salesforce and Slack both use shared app-level connector credentials.
export function hasSharedIntegrationAdminAccess(ownerId: string) {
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
