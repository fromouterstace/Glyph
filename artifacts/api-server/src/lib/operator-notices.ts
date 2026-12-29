/**
 * Batched operator notices to Discord, in the published app only. They name
 * accounts and addresses for the operator; never pass secrets, tokens, query
 * strings or message content. No logger import: the logger reports through here.
 */
import { discordWebhookUrl, postDiscordActivity } from './discord-provider';
import { discordReport, type Field, type Severity } from './discord-report';

const channels = {
  security: ['SECURITY', 'Glyph Security Monitor', 'security event'],
  logins: ['LOGINS', 'Glyph Logins & Logouts Monitor', 'sign-in event'],
  alerts: ['ALERTS', 'Glyph Alerts Monitor', 'app alert'],
  logs: ['LOGS', 'Glyph App Logs Monitor', 'log event'],
} as const;
export type NoticeChannel = keyof typeof channels;
export type NoticeContext = { severity?: Severity; ip?: string };

const INTERVAL_MS = 60_000;
const DELAY_MS = 5_000;
const LINE_LIMIT = 100;
const order: Severity[] = ['INFO', 'AUTH', 'LOW', 'MEDIUM', 'HIGH'];

type Batch = {
  lines: Map<string, number>;
  addresses: Set<string>;
  severity: Severity;
  events: number;
  omitted: number;
};
const queued = new Map<NoticeChannel, Batch>();
let timer: NodeJS.Timeout | undefined;
let lastFlush = 0;
let networkOf: (address: string) => Promise<string | null> = async () => null;

export function setNetworkResolver(resolver: typeof networkOf) {
  networkOf = resolver;
}

const webhookFor = (channel: NoticeChannel) =>
  discordWebhookUrl(`DISCORD_GLYPH_${channels[channel][0]}_WEBHOOK`);

export function notify(
  channel: NoticeChannel,
  line: string,
  { severity = 'INFO', ip }: NoticeContext = {},
) {
  if (process.env.NODE_ENV !== 'production' || !webhookFor(channel)) return;
  const batch = queued.get(channel) ?? {
    lines: new Map<string, number>(),
    addresses: new Set<string>(),
    severity,
    events: 0,
    omitted: 0,
  };
  queued.set(channel, batch);
  batch.events += 1;
  if (order.indexOf(severity) > order.indexOf(batch.severity))
    batch.severity = severity;
  if (ip && batch.addresses.size < 50)
    batch.addresses.add(ip.replace(/^::ffff:/i, ''));
  if (!batch.lines.has(line) && batch.lines.size >= LINE_LIMIT)
    batch.omitted += 1;
  else batch.lines.set(line, (batch.lines.get(line) ?? 0) + 1);
  schedule();
}

/** One batch per channel per minute, however large an attack is. */
function schedule() {
  if (timer) return;
  const wait = Math.max(DELAY_MS, lastFlush + INTERVAL_MS - Date.now());
  timer = setTimeout(() => void flushNotices(), wait);
  timer.unref();
}

async function addressFields(addresses: string[]): Promise<Field[]> {
  if (!addresses.length) return [];
  const networks = await Promise.all(
    addresses.map((address) => networkOf(address).catch(() => null)),
  );
  const list = (v6: boolean) =>
    addresses.filter((a) => a.includes(':') === v6).join('\n') || 'none';
  return [
    ['IPv4', list(false)],
    ['IPv6', list(true)],
    ['Network', [...new Set(networks.filter(Boolean))].join('\n') || 'unknown'],
  ];
}

async function send(channel: NoticeChannel, batch: Batch) {
  const webhook = webhookFor(channel);
  if (!webhook) return;
  const [, monitor, noun] = channels[channel];
  const lines = [...batch.lines].map(
    ([line, count]) => `• ${line}${count > 1 ? ` (×${count})` : ''}`,
  );
  if (batch.omitted) lines.push(`…and ${batch.omitted} events not listed`);
  const messages = discordReport({
    monitor,
    channel,
    severity: batch.severity,
    title: `${batch.events} ${noun}${batch.events === 1 ? '' : 's'} detected`,
    lines,
    fields: [
      ['Events', String(batch.events)],
      ...(await addressFields([...batch.addresses])),
    ],
  });
  for (const message of messages) await postDiscordActivity(webhook, message);
}

export async function flushNotices() {
  clearTimeout(timer);
  timer = undefined;
  lastFlush = Date.now();
  const pending = [...queued];
  queued.clear();
  await Promise.all(pending.map(([channel, batch]) => send(channel, batch)));
}

const applicationProblem = /could not|not queued|not saved|failed/i;
const hidden = new Set(['pid', 'hostname', 'service', 'level', 'time', 'msg']);

/** Primitive log fields only, so raw errors and nested data never leave. */
export function logDetails(fields: unknown, prefix = ''): string[] {
  if (!fields || typeof fields !== 'object') return [];
  return Object.entries(fields).flatMap(([key, value]) => {
    if (hidden.has(key)) return [];
    if (!prefix && (key === 'req' || key === 'res'))
      return logDetails(value, `${key}.`);
    return ['string', 'number', 'boolean'].includes(typeof value)
      ? [`${prefix}${key}=${String(value).slice(0, 120)}`]
      : [];
  });
}

const levelName = (level: number) =>
  level >= 50 ? 'ERROR' : level >= 40 ? 'WARN' : 'INFO';
const levelSeverity = (level: number): Severity =>
  level >= 50 ? 'HIGH' : level >= 40 ? 'LOW' : 'INFO';

/**
 * Forwards log messages with their primitive fields. Requests are reported
 * separately. Errors and lost data also raise alerts.
 */
export function observeLog(level: number, message: unknown, fields?: unknown) {
  if (typeof message !== 'string' || level < 30) return;
  if (message === 'request completed' || message === 'request errored') return;
  const details = logDetails(fields).join(' · ').replaceAll('`', '');
  const line = `**[${levelName(level)}]** ${message.slice(0, 200)}${details ? `\n\`${details.slice(0, 500)}\`` : ''}`;
  const severity = levelSeverity(level);
  notify('logs', line, { severity });
  if (level >= 50 || (level >= 40 && applicationProblem.test(message)))
    notify('alerts', line, { severity });
}
