export type SystemAdminIdentity = {
  createdAt?: number;
  emailAddresses: Array<{
    emailAddress: string;
    verification?: { status?: string | null } | null;
  }>;
};

export function configuredSystemAdminEmails(value: string | undefined) {
  return new Set(
    (value ?? '')
      .split(',')
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean),
  );
}

export async function isSystemAdmin(
  userId: string | null | undefined,
  configuredEmails: string | undefined,
  getUser: (id: string) => Promise<SystemAdminIdentity>,
  existingUsersBefore?: string,
) {
  const allowed = configuredSystemAdminEmails(configuredEmails);
  // Frozen, operator-configured cohort; never use server startup time or a
  // browser-provided timestamp, which would silently admit future signups.
  const cutoff = existingUsersBefore ? Date.parse(existingUsersBefore) : NaN;
  if (!userId || (!allowed.size && !Number.isFinite(cutoff))) return false;

  const user = await getUser(userId);
  const existingAccount =
    Number.isFinite(cutoff) &&
    typeof user.createdAt === 'number' &&
    Number.isFinite(user.createdAt) &&
    user.createdAt > 0 &&
    user.createdAt < cutoff;
  return user.emailAddresses.some(
    ({ emailAddress, verification }) =>
      verification?.status === 'verified' &&
      (existingAccount || allowed.has(emailAddress.toLowerCase())),
  );
}
