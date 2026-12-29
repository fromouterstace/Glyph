import { and, eq, gte, lt, isNotNull } from 'drizzle-orm';
import {
  db,
  glyphEventClassifications as verdicts,
  glyphEventTelemetry as telemetry,
  glyphEvents,
  glyphGmailConnections,
  glyphMessages,
  glyphPrivacySettings,
  glyphTrackingOptouts,
} from '@workspace/db';
import { inNetwork, lookupNetwork, parseAddress } from './ip-intelligence';
import { logger, logSafeError } from './logger';
import { classify, networkType, type Signals } from './tracking-classifier';
import { RULES, RULES_VERSION } from './tracking-rules';
import { matchValue, sealValue } from './tracking-secrets';

export const DEFAULT_PRIVACY = {
  captureNetwork: true,
  retentionDays: 30,
  internalNetworks: [] as string[],
  internalEmails: [] as string[],
};

export type Request = { ip: string; userAgent: string };
type Message = typeof glyphMessages.$inferSelect;
type Event = typeof glyphEvents.$inferSelect;

export function recipients(message: Message) {
  return [
    message.recipientEmail,
    ...message.toEmails,
    ...message.ccEmails,
    ...message.bccEmails,
  ]
    .filter(Boolean)
    .map((email) => email.toLowerCase());
}

/** An opted-out recipient stops open and click recording for that message. */
export async function isOptedOut(message: Message) {
  const rows = await db
    .select({ email: glyphTrackingOptouts.email })
    .from(glyphTrackingOptouts)
    .where(
      and(
        eq(glyphTrackingOptouts.ownerId, message.ownerId),
        eq(glyphTrackingOptouts.active, true),
      ),
    );
  if (!rows.length) return false;
  const excluded = new Set(rows.map((row) => row.email));
  return recipients(message).some((email) => excluded.has(email));
}

export async function privacySettings(ownerId: string) {
  const [stored] = await db
    .select()
    .from(glyphPrivacySettings)
    .where(eq(glyphPrivacySettings.ownerId, ownerId));
  return stored ?? { ownerId, ...DEFAULT_PRIVACY };
}

async function recentMatches(ownerId: string, ipHash: string | null, at: Date) {
  if (!ipHash) return [];
  const since = new Date(at.getTime() - RULES.duplicateSeconds * 1000);
  return db
    .select({
      messageId: glyphEvents.messageId,
      type: glyphEvents.type,
      url: glyphEvents.url,
    })
    .from(telemetry)
    .innerJoin(glyphEvents, eq(glyphEvents.id, telemetry.eventId))
    .where(
      and(
        eq(telemetry.ownerId, ownerId),
        eq(telemetry.ipHash, ipHash),
        gte(telemetry.capturedAt, since),
      ),
    )
    .limit(RULES.burstRequests);
}

function internalSignals(
  message: Message,
  settings: typeof DEFAULT_PRIVACY,
  address: string,
  mailbox: string | null,
) {
  const own = new Set(
    [...settings.internalEmails, mailbox ?? ''].map((email) =>
      email.toLowerCase(),
    ),
  );
  const everyone = recipients(message);
  return {
    internalRecipients:
      everyone.length > 0 && everyone.every((email) => own.has(email)),
    internalNetwork: settings.internalNetworks.some((block) =>
      inNetwork(address, block),
    ),
  };
}

const elapsed = (message: Message, at: Date) =>
  message.sentAt
    ? Math.max(0, Math.floor((at.getTime() - message.sentAt.getTime()) / 1000))
    : null;

async function capture(event: Event, message: Message, request: Request) {
  const [connection] = await db
    .select({ email: glyphGmailConnections.email })
    .from(glyphGmailConnections)
    .where(eq(glyphGmailConnections.ownerId, message.ownerId));
  const settings = await privacySettings(message.ownerId);
  const address = parseAddress(request.ip)?.address ?? '';
  const userAgent = request.userAgent.slice(0, 512);
  const network = address ? await lookupNetwork(address) : null;
  const keep = settings.captureNetwork;
  const ipHash = keep ? matchValue(message.ownerId, address) : null;
  const matches = await recentMatches(
    message.ownerId,
    ipHash,
    event.occurredAt,
  );
  const signals: Signals = {
    userAgent,
    asn: network?.asn ?? null,
    provider: network?.provider ?? null,
    elapsedSeconds: elapsed(message, event.occurredAt),
    recentFromAddress: matches.length,
    ...internalSignals(message, settings, address, connection?.email ?? null),
  };
  const result = classify(signals);
  const type = networkType(signals);
  await db.transaction(async (tx) => {
    await tx.insert(telemetry).values({
      eventId: event.id,
      ownerId: message.ownerId,
      ipCiphertext: keep ? sealValue(address, event.id) : null,
      userAgentCiphertext: keep ? sealValue(userAgent, event.id) : null,
      ipHash,
      asn: signals.asn,
      networkProvider: signals.provider,
      networkType: type,
      isProxy: type === 'image_proxy' || type === 'privacy_relay',
      isBot: ['LIKELY_AUTOMATED', 'SECURITY_SCANNER'].includes(
        result.classification,
      ),
      isInternal: result.classification === 'SENDER_SELF_OPEN',
      elapsedSeconds: signals.elapsedSeconds,
      expiresAt: keep
        ? new Date(
            event.occurredAt.getTime() + settings.retentionDays * 86_400_000,
          )
        : null,
      capturedAt: event.occurredAt,
    });
    await tx.insert(verdicts).values({
      eventId: event.id,
      version: RULES_VERSION,
      ...result,
      duplicate: matches.some(
        (match) =>
          match.messageId === event.messageId &&
          match.type === event.type &&
          match.url === event.url,
      ),
    });
  });
}

const pending = new Set<Promise<void>>();

/** Runs after the signal is committed; a failure never affects tracking. */
export function enrichEvent(event: Event, message: Message, request: Request) {
  const work = capture(event, message, request)
    .catch((error) =>
      logSafeError(logger, error, 'Tracking details were not saved', 'warn'),
    )
    .finally(() => pending.delete(work));
  pending.add(work);
}

export async function settleEnrichment() {
  await Promise.all(pending);
}

export const erasedTrackingFields = {
  ipCiphertext: null,
  userAgentCiphertext: null,
  ipHash: null,
  expiresAt: null,
};

/** Clears expired raw values in place; events and verdicts are retained. */
export async function expireRawTrackingData(now = new Date()) {
  const rows = await db
    .update(telemetry)
    .set(erasedTrackingFields)
    .where(and(isNotNull(telemetry.expiresAt), lt(telemetry.expiresAt, now)))
    .returning({ eventId: telemetry.eventId });
  return rows.length;
}

export function startTrackingRetention(intervalMs = 3_600_000) {
  const sweep = () =>
    void expireRawTrackingData().catch((error) =>
      logSafeError(logger, error, 'Tracking data expiry failed', 'warn'),
    );
  sweep();
  const timer = setInterval(sweep, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
