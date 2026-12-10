import { createHash } from 'node:crypto';
import { isIP } from 'node:net';

type SessionActivity = {
  ipAddress?: string;
  browserName?: string;
  deviceType?: string;
  country?: string;
};

export type AccountSession = {
  id: string;
  userId: string;
  status: string;
  createdAt: number;
  lastActiveAt: number;
  expireAt: number;
  actor?: Record<string, unknown> | null;
  latestActivity?: SessionActivity;
};

export type AccountIdentity = {
  id: string;
  twoFactorEnabled: boolean;
  primaryEmailAddressId: string | null;
  emailAddresses: {
    id: string;
    verification: { status: string } | null;
  }[];
};

export type ActiveMcpGrantRow = {
  clientId: string;
  clientName: string | null;
  scopes: string[];
  createdAt: Date;
};

export type SummarizedMcpClient = {
  clientId: string;
  clientName: string;
  activeGrantCount: number;
  scopes: string[];
  latestGrantedAt: string;
};

type Check = {
  id: string;
  title: string;
  status: 'enabled' | 'review' | 'unavailable' | 'info';
  detail: string;
};

const label = (value?: string) =>
  value?.replace(/[\p{Cc}\p{Cf}]/gu, '').slice(0, 100) || null;

export function summarizeMcpClients(
  rows: ActiveMcpGrantRow[],
): SummarizedMcpClient[] {
  const byClient = new Map<
    string,
    {
      clientName: string;
      activeGrantCount: number;
      scopes: Set<string>;
      latestMs: number;
    }
  >();
  for (const row of rows) {
    const existing = byClient.get(row.clientId);
    const createdMs = row.createdAt.getTime();
    if (!existing) {
      byClient.set(row.clientId, {
        clientName: label(row.clientName ?? undefined) ?? 'Unknown MCP client',
        activeGrantCount: 1,
        scopes: new Set(row.scopes.filter(Boolean)),
        latestMs: createdMs,
      });
      continue;
    }
    existing.activeGrantCount += 1;
    if (createdMs > existing.latestMs) existing.latestMs = createdMs;
    for (const scope of row.scopes) {
      if (scope) existing.scopes.add(scope);
    }
  }
  return Array.from(byClient.entries())
    .map(([clientId, entry]) => ({
      clientId,
      clientName: entry.clientName,
      activeGrantCount: entry.activeGrantCount,
      scopes: Array.from(entry.scopes).sort(),
      latestGrantedAt: new Date(entry.latestMs).toISOString(),
    }))
    .sort(
      (a, b) =>
        b.latestGrantedAt.localeCompare(a.latestGrantedAt) ||
        a.clientName.localeCompare(b.clientName),
    );
}

export function securitySession(
  session: AccountSession,
  ownerId: string,
  currentSessionId: string,
) {
  if (session.userId !== ownerId)
    throw new Error('Security provider ownership mismatch.');
  const activity = session.latestActivity;
  const ip = activity?.ipAddress;
  return {
    id: createHash('sha256').update(session.id).digest('hex'),
    current: session.id === currentSessionId,
    status: label(session.status) ?? 'unknown',
    startedAt: new Date(session.createdAt).toISOString(),
    lastActiveAt: new Date(session.lastActiveAt).toISOString(),
    expiresAt: new Date(session.expireAt).toISOString(),
    ipAddress: ip && isIP(ip) ? ip : null,
    browser: label(activity?.browserName),
    device: label(activity?.deviceType),
    country: label(activity?.country),
    impersonated: session.actor != null,
  };
}

export function accountSecurityChecks({
  user,
  currentSession,
  activeSessionCount,
  deniedAdminCount,
  activeMcpGrantCount,
}: {
  user: AccountIdentity;
  currentSession: AccountSession;
  activeSessionCount: number;
  deniedAdminCount: number;
  activeMcpGrantCount: number;
}): Check[] {
  const primary = user.emailAddresses.find(
    (email) => email.id === user.primaryEmailAddressId,
  );
  const verified = primary?.verification?.status === 'verified';
  return [
    {
      id: 'mfa',
      title: 'Multi-factor authentication',
      status: user.twoFactorEnabled ? 'enabled' : 'review',
      detail: user.twoFactorEnabled
        ? 'Your sign-in provider reports two-factor authentication enabled.'
        : 'Your account does not have provider-level two-factor authentication enabled. A connected identity provider may have its own protections.',
    },
    {
      id: 'verified-email',
      title: 'Primary email verification',
      status: verified ? 'enabled' : 'review',
      detail: verified
        ? 'Your sign-in provider reports your primary email verified.'
        : 'Your primary email is missing or is not reported as verified.',
    },
    {
      id: 'concurrent-sessions',
      title: 'Concurrent sessions',
      status: activeSessionCount > 1 ? 'review' : 'info',
      detail:
        activeSessionCount > 1
          ? `${activeSessionCount} active sessions. Review unfamiliar devices and networks; multiple sessions alone do not prove compromise.`
          : `${activeSessionCount} active sessions reported by the sign-in provider. This is not proof that the account is safe.`,
    },
    {
      id: 'impersonation',
      title: 'Current session impersonation',
      status: currentSession.actor != null ? 'review' : 'info',
      detail:
        currentSession.actor != null
          ? 'The provider marks this session as impersonated. Verify that this access was authorized.'
          : 'The provider does not mark this session as impersonated. This does not rule out stolen credentials.',
    },
    {
      id: 'admin-denials',
      title: 'Denied administration access',
      status: deniedAdminCount > 0 ? 'review' : 'info',
      detail: `${deniedAdminCount} unique sessions on your account attempted restricted administration access observed by Glyph. These may be accidental, not hostile.`,
    },
    {
      id: 'mcp-authorizations',
      title: 'MCP authorizations',
      status: 'info',
      detail: `${activeMcpGrantCount} unrevoked MCP grants have unexpired refresh authorization. These are separate from browser sessions; a grant is not evidence of recent use.`,
    },
    {
      id: 'coverage',
      title: 'Account takeover and failed sign-ins',
      status: 'unavailable',
      detail:
        'Glyph does not currently receive failed sign-in, password-change, email-change, breached-password or confirmed account-takeover events. No automated takeover detection or security alert delivery is enabled by this view.',
    },
  ];
}
