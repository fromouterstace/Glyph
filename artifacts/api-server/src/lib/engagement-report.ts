import { randomUUID } from 'node:crypto';
import { and, desc, eq, gte, inArray, isNull, lt } from 'drizzle-orm';
import {
  glyphEventClassifications as verdicts,
  glyphEvents,
  glyphEventTelemetry as telemetry,
  glyphMessages,
  glyphPrivacySettings,
  glyphSequenceAttempts,
  glyphSequenceEnrollments,
  glyphSequences,
  glyphTrackingAccessLog,
  glyphTrackingOptouts,
} from '@workspace/db';
import { withOwnerTransaction } from './owner-database';
import { RULES_VERSION } from './tracking-rules';
import { openValue } from './tracking-secrets';
import {
  erasedTrackingFields,
  privacySettings,
  recipients,
} from './tracking-telemetry';

export type EngagementFilters = {
  from?: string;
  to?: string;
  sequenceId?: string;
  contact?: string;
  provider?: string;
  classification?: string;
  minConfidence?: number;
};

const MESSAGE_LIMIT = 5000;
const EVENT_LIMIT = 20000;

async function scopedMessages(ownerId: string, filters: EngagementFilters) {
  return withOwnerTransaction(ownerId, async (tx) => {
    const rows = await tx
      .select()
      .from(glyphMessages)
      .where(
        and(
          eq(glyphMessages.ownerId, ownerId),
          eq(glyphMessages.status, 'sent'),
          isNull(glyphMessages.archivedAt),
          filters.from
            ? gte(glyphMessages.sentAt, new Date(filters.from))
            : undefined,
          filters.to
            ? lt(
                glyphMessages.sentAt,
                new Date(Date.parse(filters.to) + 86_400_000),
              )
            : undefined,
        ),
      )
      .orderBy(desc(glyphMessages.sentAt))
      .limit(MESSAGE_LIMIT + 1);
    const campaigns = await tx
      .select({
        messageId: glyphSequenceAttempts.messageId,
        id: glyphSequences.id,
        name: glyphSequences.name,
      })
      .from(glyphSequenceAttempts)
      .innerJoin(
        glyphSequenceEnrollments,
        eq(glyphSequenceEnrollments.id, glyphSequenceAttempts.enrollmentId),
      )
      .innerJoin(
        glyphSequences,
        eq(glyphSequences.id, glyphSequenceEnrollments.sequenceId),
      )
      .where(eq(glyphSequenceAttempts.ownerId, ownerId));
    return { rows, campaigns };
  });
}

async function eventsFor(ownerId: string, messageIds: string[]) {
  if (!messageIds.length) return [];
  return withOwnerTransaction(ownerId, (tx) =>
    tx
      .select({ event: glyphEvents, detail: telemetry, verdict: verdicts })
      .from(glyphEvents)
      .leftJoin(telemetry, eq(telemetry.eventId, glyphEvents.id))
      .leftJoin(
        verdicts,
        and(
          eq(verdicts.eventId, glyphEvents.id),
          eq(verdicts.version, RULES_VERSION),
        ),
      )
      .where(inArray(glyphEvents.messageId, messageIds))
      .orderBy(desc(glyphEvents.occurredAt))
      .limit(EVENT_LIMIT + 1),
  );
}

type Row = Awaited<ReturnType<typeof eventsFor>>[number];

/** Events recorded before classification existed stay honestly unclassified. */
const kind = (row: Row) => row.verdict?.classification ?? 'UNKNOWN';

function matches(row: Row, filters: EngagementFilters) {
  if (filters.provider && row.detail?.networkProvider !== filters.provider)
    return false;
  if (filters.classification && kind(row) !== filters.classification)
    return false;
  return (row.verdict?.confidence ?? 0) >= (filters.minConfidence ?? 0);
}

const share = (part: number, whole: number) => (whole ? part / whole : 0);

const messagesWith = (rows: Row[], test: (row: Row) => boolean) =>
  new Set(rows.filter(test).map((row) => row.event.messageId));

export function engagementMetrics(
  messages: Array<{ id: string; trackOpens: boolean; trackClicks: boolean }>,
  rows: Row[],
) {
  const openTracked = new Set(
    messages.filter((m) => m.trackOpens).map((m) => m.id),
  );
  const clickTracked = messages.filter((m) => m.trackClicks).length;
  const opens = rows.filter(
    (row) => row.event.type === 'open' && openTracked.has(row.event.messageId),
  );
  const count = (name: string) =>
    opens.filter((row) => kind(row) === name).length;
  const counted = (row: Row) =>
    !row.verdict?.duplicate &&
    !['SENDER_SELF_OPEN', 'SECURITY_SCANNER'].includes(kind(row));
  return {
    trackedMessages: openTracked.size,
    totalPixelRequests: opens.length,
    rawOpenRate: share(messagesWith(opens, () => true).size, openTracked.size),
    uniqueOpenRate: share(messagesWith(opens, counted).size, openTracked.size),
    estimatedHumanOpenRate: share(
      messagesWith(opens, (row) => kind(row) === 'LIKELY_HUMAN').size,
      openTracked.size,
    ),
    likelyHumanOpens: count('LIKELY_HUMAN'),
    likelyAutomatedOpens: count('LIKELY_AUTOMATED'),
    privacyProxyOpens: count('PRIVACY_PROXY'),
    securityScannerOpens: count('SECURITY_SCANNER'),
    senderSelfOpens: count('SENDER_SELF_OPEN'),
    unclassifiedOpens: count('UNKNOWN'),
    duplicateOpens: opens.filter((row) => row.verdict?.duplicate).length,
    clickThroughRate: share(
      messagesWith(rows, (row) => row.event.type === 'click').size,
      clickTracked,
    ),
    replyRate: share(
      messagesWith(rows, (row) => row.event.type === 'reply').size,
      messages.length,
    ),
  };
}

export async function engagementReport(
  ownerId: string,
  filters: EngagementFilters,
) {
  const { rows: found, campaigns } = await scopedMessages(ownerId, filters);
  const campaignOf = new Map(campaigns.map((c) => [c.messageId, c]));
  const contact = filters.contact?.trim().toLowerCase();
  const messages = found.slice(0, MESSAGE_LIMIT).filter((message) => {
    if (
      filters.sequenceId &&
      campaignOf.get(message.id)?.id !== filters.sequenceId
    )
      return false;
    // One shared pixel cannot say which of several recipients opened.
    const people = recipients(message);
    return !contact || (new Set(people).size === 1 && people.includes(contact));
  });
  const all = await eventsFor(
    ownerId,
    messages.map((m) => m.id),
  );
  const signals = all
    .slice(0, EVENT_LIMIT)
    .filter((row) => row.event.type !== 'sent' && matches(row, filters));
  const byId = new Map(messages.map((m) => [m.id, m]));
  return {
    estimate: true,
    partial: found.length > MESSAGE_LIMIT || all.length > EVENT_LIMIT,
    metrics: engagementMetrics(messages, signals),
    campaigns: [
      ...new Map(campaigns.map((c) => [c.id, { id: c.id, name: c.name }])),
    ].map(([, value]) => value),
    providers: [
      ...new Set(all.flatMap((row) => row.detail?.networkProvider ?? [])),
    ].sort(),
    events: signals
      .slice(0, 100)
      .map((row) =>
        describeEvent(
          row,
          byId.get(row.event.messageId)!,
          campaignOf.get(row.event.messageId)?.name ?? null,
        ),
      ),
  };
}

const noDetail = {
  asn: null,
  networkProvider: null,
  networkType: null,
  isProxy: null,
  isBot: null,
  isInternal: null,
  elapsedSeconds: null,
  ipCiphertext: null,
  userAgentCiphertext: null,
};
const noVerdict = {
  confidence: null,
  reasons: [] as string[],
  version: null,
  duplicate: false,
};

function describeEvent(
  row: Row,
  message: Parameters<typeof recipients>[0],
  campaign: string | null,
) {
  const people = [...new Set(recipients(message))];
  const { ipCiphertext, userAgentCiphertext, elapsedSeconds, ...detail } = {
    ...noDetail,
    ...row.detail,
  };
  const verdict = { ...noVerdict, ...row.verdict };
  return {
    eventId: row.event.id,
    emailId: message.id,
    contact: people.length === 1 ? people[0] : null,
    campaign,
    subject: message.subject,
    eventType: row.event.type,
    timestamp: row.event.occurredAt.toISOString(),
    classification: kind(row),
    confidence: verdict.confidence,
    reasons: verdict.reasons,
    version: verdict.version,
    duplicate: verdict.duplicate,
    asn: detail.asn,
    networkProvider: detail.networkProvider,
    networkType: detail.networkType,
    isProxy: detail.isProxy,
    isBot: detail.isBot,
    isInternal: detail.isInternal,
    elapsedSecondsSinceSend: elapsedSeconds,
    hasRawDetails: Boolean(ipCiphertext || userAgentCiphertext),
  };
}

type Transaction = Parameters<Parameters<typeof withOwnerTransaction>[1]>[0];

const audit = (
  tx: Transaction,
  ownerId: string,
  action: string,
  subject: string,
) =>
  tx
    .insert(glyphTrackingAccessLog)
    .values({ id: randomUUID(), ownerId, action, subject });

/** Returns unexpired raw values only, and records that they were viewed. */
export async function revealEvent(ownerId: string, eventId: string) {
  return withOwnerTransaction(ownerId, async (tx) => {
    const [row] = await tx
      .select()
      .from(telemetry)
      .where(
        and(eq(telemetry.eventId, eventId), eq(telemetry.ownerId, ownerId)),
      );
    if (!row) return null;
    await audit(tx, ownerId, 'reveal', eventId);
    const live = row.expiresAt !== null && row.expiresAt > new Date();
    return {
      ipAddress: live ? openValue(row.ipCiphertext, eventId) : null,
      userAgent: live ? openValue(row.userAgentCiphertext, eventId) : null,
    };
  });
}

export async function readPrivacy(ownerId: string) {
  const settings = await privacySettings(ownerId);
  const optOuts = await withOwnerTransaction(ownerId, (tx) =>
    tx
      .select({ email: glyphTrackingOptouts.email })
      .from(glyphTrackingOptouts)
      .where(
        and(
          eq(glyphTrackingOptouts.ownerId, ownerId),
          eq(glyphTrackingOptouts.active, true),
        ),
      ),
  );
  return {
    captureNetwork: settings.captureNetwork,
    retentionDays: settings.retentionDays,
    internalNetworks: settings.internalNetworks,
    internalEmails: settings.internalEmails,
    optOuts: optOuts.map((row) => row.email).sort(),
  };
}

export async function savePrivacy(
  ownerId: string,
  settings: {
    captureNetwork: boolean;
    retentionDays: number;
    internalNetworks: string[];
    internalEmails: string[];
  },
) {
  const values = { ...settings, updatedAt: new Date() };
  await withOwnerTransaction(ownerId, async (tx) => {
    await tx
      .insert(glyphPrivacySettings)
      .values({ ownerId, ...values })
      .onConflictDoUpdate({
        target: glyphPrivacySettings.ownerId,
        set: values,
      });
    await audit(tx, ownerId, 'settings', 'privacy');
  });
  return readPrivacy(ownerId);
}

export async function setOptOut(
  ownerId: string,
  email: string,
  active: boolean,
) {
  const address = email.trim().toLowerCase();
  await withOwnerTransaction(ownerId, async (tx) => {
    await tx
      .insert(glyphTrackingOptouts)
      .values({ ownerId, email: address, active })
      .onConflictDoUpdate({
        target: [glyphTrackingOptouts.ownerId, glyphTrackingOptouts.email],
        set: { active, updatedAt: new Date() },
      });
    await audit(tx, ownerId, active ? 'opt_out' : 'opt_in', address);
  });
  return readPrivacy(ownerId);
}

/** Clears personal tracking details; event counts and verdicts are retained. */
export async function eraseContactData(ownerId: string, email: string) {
  const address = email.trim().toLowerCase();
  return withOwnerTransaction(ownerId, async (tx) => {
    const messages = await tx
      .select()
      .from(glyphMessages)
      .where(eq(glyphMessages.ownerId, ownerId));
    const ids = messages
      .filter((message) => recipients(message).includes(address))
      .map((message) => message.id);
    const events = ids.length
      ? await tx
          .select({ id: glyphEvents.id })
          .from(glyphEvents)
          .where(inArray(glyphEvents.messageId, ids))
      : [];
    const cleared = events.length
      ? await tx
          .update(telemetry)
          .set({
            ...erasedTrackingFields,
            asn: null,
            networkProvider: null,
            networkType: 'unknown',
          })
          .where(
            and(
              eq(telemetry.ownerId, ownerId),
              inArray(
                telemetry.eventId,
                events.map((event) => event.id),
              ),
            ),
          )
          .returning({ eventId: telemetry.eventId })
      : [];
    await audit(tx, ownerId, 'erase_contact', address);
    return { eventsCleared: cleared.length };
  });
}
