import { clerkClient } from '@clerk/express';
import { isSystemAdmin } from './system-admin';
import { withinDeadline } from './alert-policy';

export function hasSlackAdminAccess(ownerId: string) {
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
