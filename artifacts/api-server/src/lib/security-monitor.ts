import { getAuth } from '@clerk/express';
import type { NextFunction, Request, Response } from 'express';
import type { Severity } from './discord-report';
import { quoted } from './discord-report';
import { lookupNetwork } from './ip-intelligence';
import { notify, setNetworkResolver } from './operator-notices';
import { serializeRequestLog } from './request-log';

setNetworkResolver(async (address) => {
  const network = await lookupNetwork(address);
  return network ? `AS${network.asn} ${network.provider}` : null;
});

/** Forwarded entries the published proxies add themselves; see app.ts. */
const PROXY_ENTRIES = 4;
const WINDOW_MS = 600_000;
const bursts = new Map<string, { count: number; since: number }>();

/** True once, when a source reaches the threshold within the window. */
function reached(key: string, threshold: number, now: number) {
  if (bursts.size > 5000) bursts.clear();
  let burst = bursts.get(key);
  if (!burst || now - burst.since > WINDOW_MS) {
    burst = { count: 0, since: now };
    bursts.set(key, burst);
  }
  burst.count += 1;
  return burst.count === threshold;
}

export type Observation = {
  method: string;
  url: string;
  status: number;
  ip?: string;
  forwarded?: string;
  userAgent?: string;
  account?: string | null;
  durationMs?: number;
};

/** Route with query strings and capability tokens removed. */
function route({ method, url }: Observation) {
  const path = serializeRequestLog({ method, url }).url ?? '';
  return quoted(
    `${method} ${path.replace(/\/[A-Za-z0-9_-]{32,}(?=\/|$)/g, '/[redacted]')}`,
  );
}

function detail(o: Observation) {
  return [
    `IP ${quoted(o.ip ?? '', 45)}`,
    `account ${o.account ?? 'anonymous'}`,
    `agent ${quoted(o.userAgent ?? '')}`,
    ...(o.durationMs === undefined ? [] : [`${o.durationMs} ms`]),
  ].join(' · ');
}

const burstRules = [
  {
    type: 'credential_probing',
    name: 'Repeated denied requests (possible credential probing)',
    threshold: 10,
    matches: (o: Observation) => o.status === 401 || o.status === 403,
  },
  {
    type: 'path_probing',
    name: 'Many unknown addresses requested (possible probing)',
    threshold: 20,
    matches: (o: Observation) => o.status === 404,
  },
  {
    type: 'click_attack',
    name: 'Unusual tracked-link volume (possible click attack)',
    threshold: 30,
    matches: (o: Observation) => o.url.includes('/glyph/l/'),
  },
];

function report(
  o: Observation,
  severity: Severity,
  type: string,
  text: string,
) {
  notify(
    'security',
    `**[${severity} / ${type}]** ${text}: ${route(o)} → ${o.status}\n${detail(o)}`,
    { severity, ip: o.ip },
  );
}

function reportImmediate(o: Observation) {
  if (o.status >= 500) report(o, 'HIGH', 'server_error', 'Server error');
  if (o.status === 429) report(o, 'MEDIUM', 'rate_limit', 'Rate limit hit');
  const forwarded = o.forwarded?.split(',') ?? [];
  if (forwarded.length > PROXY_ENTRIES)
    report(
      o,
      'MEDIUM',
      'ip_spoofing',
      `Caller added a forwarding address ${quoted(forwarded.slice(0, -PROXY_ENTRIES).join(','), 120)}`,
    );
}

export function observeResponse(o: Observation, now = Date.now()) {
  // Frequent platform probes would drown out everything else.
  if (!/\/(?:healthz|readyz)(?:\?|$)/.test(o.url))
    notify('logs', `**[${o.status}]** ${route(o)}\n${detail(o)}`, { ip: o.ip });
  reportImmediate(o);
  for (const rule of burstRules)
    if (rule.matches(o) && reached(`${rule.type}|${o.ip}`, rule.threshold, now))
      report(o, 'HIGH', rule.type, rule.name);
}

function accountOf(req: Request) {
  try {
    return getAuth(req).userId;
  } catch {
    // Routes above the sign-in middleware have no authentication context.
    return null;
  }
}

export function securityMonitor(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const started = Date.now();
  const url = req.originalUrl;
  res.on('finish', () =>
    observeResponse({
      method: req.method,
      url,
      status: res.statusCode,
      ip: req.ip,
      forwarded: req.get('x-forwarded-for'),
      userAgent: req.get('user-agent'),
      account: accountOf(req),
      durationMs: Date.now() - started,
    }),
  );
  next();
}
