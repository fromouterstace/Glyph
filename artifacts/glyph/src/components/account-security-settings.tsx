import { useState } from 'react';
import { useUser } from '@clerk/react';
import {
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import {
  getGetAccountSecurityQueryKey,
  useGetAccountSecurity,
  type AccountSecurity,
  type SecurityCheck,
  type SecuritySession,
} from '@workspace/api-client-react';
import { Skeleton } from '@/components/ui/skeleton';
import { Caveat, ErrorState } from '@/components/bits';
import { errorText, useSession } from '@/lib/glyph';
import { SecurityMcpGrants } from './security-mcp-grants';
import { SecuritySessionLogout } from './security-session-logout';

export const SECURITY_PAGE_SIZE = 25;
const REFRESH_MS = 60_000;

const STATUS: Record<SecurityCheck['status'], { label: string; tone: string }> =
  {
    enabled: {
      label: 'Enabled',
      tone: 'border-[hsl(176_45%_32%/0.35)] bg-accent text-accent-foreground',
    },
    review: {
      label: 'Review',
      tone: 'border-destructive/40 bg-destructive/10 text-destructive',
    },
    unavailable: {
      label: 'Not monitored',
      tone: 'border-border bg-muted text-muted-foreground',
    },
    info: {
      label: 'Info',
      tone: 'border-[hsl(40_70%_52%/0.45)] bg-[hsl(40_70%_52%/0.12)] text-foreground',
    },
  };

function fmt(iso: string | null | undefined) {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleString();
}

export function AccountSecuritySettings() {
  const { canRequest } = useSession();
  const { user } = useUser();
  const userId = user?.id;
  const [page, setPage] = useState({ owner: userId, offset: 0 });
  const offset = page.owner === userId ? page.offset : 0;
  const params = { offset, limit: SECURITY_PAGE_SIZE };
  const enabled = canRequest && !!userId;
  const q = useGetAccountSecurity(params, {
    query: {
      enabled,
      retry: false,
      refetchInterval: enabled ? REFRESH_MS : false,
      queryKey: [
        ...getGetAccountSecurityQueryKey(params),
        userId ?? 'signed-out',
      ],
    },
  });
  if (!enabled) return null;

  return (
    <section
      className="border border-border bg-card"
      data-testid="settings-account-security"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-3">
        <h2 className="flex items-center gap-2 font-display text-lg font-bold">
          <ShieldAlert className="size-4" /> Account security
        </h2>
        <button
          data-testid="button-refresh-security"
          onClick={() => void q.refetch()}
          disabled={q.isFetching}
          className="inline-flex items-center gap-1.5 rounded-sm border border-border px-2.5 py-1 text-xs font-medium hover:bg-muted disabled:opacity-50"
        >
          <RefreshCw
            className={`size-3 ${q.isFetching ? 'animate-spin' : ''}`}
          />
          {q.isFetching ? 'Checking' : 'Refresh'}
        </button>
      </div>
      <div className="space-y-5 p-5">
        <p className="text-sm text-muted-foreground">
          Private to you. Review evidence from your sign-in provider and Glyph,
          and log out individual active sessions. This is not a clean bill of
          health and cannot confirm or rule out account takeover.
        </p>
        {q.isError ? (
          <ErrorState error={errorText(q.error)} onRetry={() => q.refetch()} />
        ) : !q.data ? (
          <div className="space-y-3" data-testid="security-loading">
            <Skeleton className="h-16" />
            <Skeleton className="h-40" />
          </div>
        ) : (
          <Body
            key={userId}
            data={q.data}
            onPage={(nextOffset) =>
              setPage({ owner: userId, offset: nextOffset })
            }
          />
        )}
      </div>
    </section>
  );
}

function Body({
  data,
  onPage,
}: {
  data: AccountSecurity;
  onPage: (o: number) => void;
}) {
  const stats: [string, string, number | string][] = [
    ['active', 'Active sessions', data.activeSessionCount],
    ['logins', 'Sign-ins observed', data.observedLoginCount],
    ['denied', 'Denied admin attempts', data.deniedAdminCount],
    ['mcp', 'Active MCP grants', data.activeMcpGrantCount],
  ];
  const from = data.sessions.length === 0 ? 0 : data.offset + 1;
  const to =
    data.sessions.length === 0 ? 0 : data.offset + data.sessions.length;
  return (
    <>
      <div className="flex flex-wrap gap-x-6 gap-y-1 font-mono text-[11px] text-muted-foreground">
        <span data-testid="text-security-checked">
          Checked {fmt(data.checkedAt) ?? 'unknown'}
        </span>
        <span data-testid="text-last-sign-in">
          Last sign-in {fmt(data.lastSignInAt) ?? 'not reported by provider'}
        </span>
      </div>

      <dl className="grid grid-cols-2 border border-border sm:grid-cols-4">
        {stats.map(([id, label, v]) => (
          <div
            key={id}
            className="border-border p-3 odd:border-r sm:border-r sm:last:border-r-0 [&:nth-child(-n+2)]:border-b sm:[&:nth-child(-n+2)]:border-b-0"
          >
            <dt className="text-[11px] text-muted-foreground">{label}</dt>
            <dd
              className="font-display text-2xl font-bold"
              data-testid={`stat-security-${id}`}
            >
              {v}
            </dd>
          </div>
        ))}
      </dl>

      <div>
        <h3 className="mb-2 font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
          Checks
        </h3>
        {data.checks.length === 0 ? (
          <p
            className="text-sm text-muted-foreground"
            data-testid="text-no-checks"
          >
            No checks were returned. That is not evidence of safety.
          </p>
        ) : (
          <ul className="divide-y divide-border border border-border">
            {data.checks.map((c) => (
              <li
                key={c.id}
                className="flex flex-col gap-1 p-3 sm:flex-row sm:items-start sm:gap-3"
                data-testid={`check-${c.id}`}
              >
                <span
                  className={`w-fit shrink-0 rounded-sm border px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider ${STATUS[c.status]?.tone ?? STATUS.info.tone}`}
                  data-testid={`status-check-${c.id}`}
                >
                  {STATUS[c.status]?.label ?? c.status}
                </span>
                <div>
                  <div className="text-sm font-medium">{c.title}</div>
                  <p className="text-xs text-muted-foreground">{c.detail}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <SecurityMcpGrants clients={data.mcpClients} />

      <div data-testid="caveat-ip">
        <Caveat>
          IP shown is the latest provider-observed activity for each session,
          not guaranteed to be the original login IP. VPNs, mobile carriers,
          corporate proxies and relays can make your own sessions appear from
          unfamiliar addresses or countries. History is limited to what the
          provider retains; older sessions may be gone. Glyph does not monitor
          failed sign-ins or password breaches. The sign-ins observed count
          includes only unique signed-in sessions that reached Glyph; it is not
          a count of all provider sign-ins.
        </Caveat>
      </div>

      <div>
        <h3 className="mb-2 font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
          Sessions
        </h3>
        {data.sessions.length === 0 ? (
          <div
            className="border border-dashed border-border p-5 text-center text-sm text-muted-foreground"
            data-testid="empty-sessions"
          >
            {data.offset > 0
              ? 'No sessions on this page.'
              : 'The provider returned no session history. Missing history is not proof that no one else signed in.'}
          </div>
        ) : (
          <ul className="space-y-2">
            {data.sessions.map((s) => (
              <SessionRow key={s.id} s={s} offset={data.offset} />
            ))}
          </ul>
        )}
        <div className="mt-3 flex items-center justify-between gap-2 text-xs">
          <span
            className="font-mono text-muted-foreground"
            data-testid="text-session-range"
          >
            {from}-{to} of {data.totalSessions}
          </span>
          <div className="flex gap-2">
            <button
              data-testid="button-sessions-prev"
              disabled={data.offset === 0}
              onClick={() => onPage(Math.max(0, data.offset - data.limit))}
              className="inline-flex items-center gap-1 rounded-sm border border-border px-2.5 py-1 hover:bg-muted disabled:opacity-40"
            >
              <ChevronLeft className="size-3" /> Newer
            </button>
            <button
              data-testid="button-sessions-next"
              disabled={!data.hasMore}
              onClick={() => onPage(data.offset + data.limit)}
              className="inline-flex items-center gap-1 rounded-sm border border-border px-2.5 py-1 hover:bg-muted disabled:opacity-40"
            >
              Older <ChevronRight className="size-3" />
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

function SessionRow({ s, offset }: { s: SecuritySession; offset: number }) {
  const missing = (
    <span className="italic text-muted-foreground">not reported</span>
  );
  return (
    <li
      className={`border p-3 text-xs ${s.impersonated ? 'border-destructive/50' : s.current ? 'border-primary/40' : 'border-border'}`}
      data-testid={`row-session-${s.id}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span
          className="break-all font-mono text-sm"
          data-testid={`text-session-ip-${s.id}`}
        >
          {s.ipAddress ?? 'IP not reported'}
        </span>
        {s.current && (
          <span className="rounded-sm bg-primary px-1.5 py-0.5 font-mono text-[10px] uppercase text-primary-foreground">
            This session
          </span>
        )}
        {s.impersonated && (
          <span
            className="rounded-sm bg-destructive px-1.5 py-0.5 font-mono text-[10px] uppercase text-destructive-foreground"
            data-testid={`status-impersonated-${s.id}`}
          >
            Impersonated
          </span>
        )}
        <span className="rounded-sm border border-border px-1.5 py-0.5 font-mono text-[10px] uppercase text-muted-foreground">
          {s.status}
        </span>
        <SecuritySessionLogout session={s} offset={offset} />
      </div>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 sm:grid-cols-[auto_1fr_auto_1fr]">
        <dt className="text-muted-foreground">Location</dt>
        <dd>{s.country ?? missing}</dd>
        <dt className="text-muted-foreground">Device</dt>
        <dd>{[s.browser, s.device].filter(Boolean).join(' / ') || missing}</dd>
        <dt className="text-muted-foreground">Started</dt>
        <dd>{fmt(s.startedAt) ?? missing}</dd>
        <dt className="text-muted-foreground">Last active</dt>
        <dd>{fmt(s.lastActiveAt) ?? missing}</dd>
        <dt className="text-muted-foreground">Expires</dt>
        <dd>{fmt(s.expiresAt) ?? missing}</dd>
      </dl>
    </li>
  );
}
