import { clerkClient } from '@clerk/express';
import type { Request } from 'express';
import { quoted } from './discord-report';
import { notify } from './operator-notices';
import { isSystemAdmin } from './system-admin';

export type SessionEvent = 'LOGIN' | 'LOGOUT' | 'ADMIN DENIED';

async function account(ownerId: string) {
  const user = await clerkClient.users.getUser(ownerId);
  const admin = await isSystemAdmin(
    ownerId,
    process.env.GLYPH_ADMIN_EMAILS,
    async () => user,
    process.env.GLYPH_ADMIN_EXISTING_USERS_BEFORE,
  );
  const name = [user.firstName, user.lastName].filter(Boolean).join(' ');
  const email = user.emailAddresses[0]?.emailAddress ?? 'no email';
  return `${name || 'Unnamed'} (${email}) — ${admin ? 'Admin' : 'Standard'}`;
}

async function activeSessions(ownerId: string) {
  const list = await clerkClient.sessions.getSessionList({
    userId: ownerId,
    status: 'active',
    limit: 1,
  });
  return String(list.totalCount);
}

/** Posts a sign-in event with the account and device behind the request. */
export async function announceSession(
  event: SessionEvent,
  ownerId: string,
  sessionId: string,
  req: Request,
) {
  if (process.env.NODE_ENV !== 'production') return;
  const who = await account(ownerId).catch(() => 'Account lookup failed');
  const active = await activeSessions(ownerId).catch(() => 'unavailable');
  const line = [
    `**[${event}]** ${who}`,
    `sid ${quoted(sessionId.slice(0, 16))} · user ${quoted(ownerId)}`,
    `IP ${quoted(req.ip ?? '', 45)} · active sessions ${active}`,
    `agent ${quoted(req.get('user-agent') ?? '')}`,
  ].join('\n');
  const denied = event === 'ADMIN DENIED';
  notify(denied ? 'security' : 'logins', line, {
    severity: denied ? 'MEDIUM' : 'AUTH',
    ip: req.ip,
  });
}
