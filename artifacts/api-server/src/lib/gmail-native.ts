import { and, desc, eq, isNull, min, or } from 'drizzle-orm';
import {
  db,
  glyphLinks,
  glyphMessages,
  type GlyphMessage,
} from '@workspace/db';
import {
  userGmailRequest,
  requireMailboxOwner,
  type MailboxContext,
} from './gmail';
import { matchesNativeSend, type SentCandidate } from './native-verification';
import { confirmSentMessage } from './message-lifecycle';
import { storeConversationHeaders } from './conversation-storage';
import { gmailDisplayHtml } from './gmail-display-html';
import { operationTiming } from './operation-timing';
import { createHeaderReader, createScanBudget } from './reply-header-scan';
import {
  acquireNativeSyncLease,
  advanceNativeSyncPage,
  releaseNativeSyncLease,
} from './native-sync-state';

type NativeSyncResult = {
  confirmed: number;
  pending: number;
  cacheable: boolean;
};

const scans = new Map<
  string,
  { at: number; result: { confirmed: number; pending: number } }
>();
const inFlight = new Map<string, Promise<NativeSyncResult>>();
const candidateCache = new Map<
  string,
  { at: number; candidate: SentCandidate }
>();
const headChecks = new Map<
  string,
  { checkedAt: number; latestDraftAt: number }
>();
const headRefreshIntervalMs = 60_000;

function latestDraftCreatedAt(pending: GlyphMessage[]) {
  return pending.reduce(
    (max, message) =>
      message.status === 'draft'
        ? Math.max(max, message.createdAt.getTime())
        : max,
    0,
  );
}

function markHeadChecked(identityKey: string, pending: GlyphMessage[]) {
  if (headChecks.size > 1000) headChecks.clear();
  headChecks.set(identityKey, {
    checkedAt: Date.now(),
    latestDraftAt: latestDraftCreatedAt(pending),
  });
}

export async function syncNative(
  ownerId: string,
  freshSignal = false,
  canContinue = () => true,
) {
  const timing = operationTiming('native_sync');
  let ok = false;
  try {
    const result = await ownedSync(ownerId, freshSignal, timing, canContinue);
    ok = true;
    return { confirmed: result.confirmed, pending: result.pending };
  } finally {
    timing.finish(ok);
  }
}

async function ownedSync(
  ownerId: string,
  freshSignal: boolean,
  timing: ReturnType<typeof operationTiming>,
  canContinue: () => boolean,
): Promise<NativeSyncResult> {
  const mailbox = await timing.measure('mailbox', () =>
    requireMailboxOwner(ownerId),
  );
  const identityKey = `${mailbox.identity}:${ownerId}`;
  const previous = scans.get(identityKey);
  if (previous && Date.now() - previous.at < (freshSignal ? 5_000 : 25_000))
    return { ...previous.result, cacheable: true };
  const running = inFlight.get(identityKey);
  if (running) return running;
  const task = scanNative(
    ownerId,
    mailbox,
    identityKey,
    freshSignal,
    timing,
    canContinue,
  );
  inFlight.set(identityKey, task);
  try {
    const result = await task;
    if (result.cacheable) {
      if (scans.size > 1000) scans.clear();
      scans.set(identityKey, {
        at: Date.now(),
        result: { confirmed: result.confirmed, pending: result.pending },
      });
    }
    return result;
  } finally {
    inFlight.delete(identityKey);
  }
}

function candidateIds(pending: GlyphMessage[]) {
  return pending
    .filter((message) => message.status === 'sent' && message.gmailId)
    .slice(0, 25)
    .map((message) => message.gmailId!);
}

async function reconcileNativeMatch(
  ownerId: string,
  mailbox: MailboxContext,
  timing: ReturnType<typeof operationTiming>,
  message: GlyphMessage,
  candidate: SentCandidate,
) {
  if (!matchesNativeSend(candidate, message, mailbox.email))
    return { matched: false, confirmed: false };
  await timing.measure('storage', () =>
    retainDisplayHtml(ownerId, message, candidate),
  );
  if (message.status === 'sent') return { matched: true, confirmed: false };

  const millis = Number(candidate.internalDate);
  const sentAt = Number.isFinite(millis) ? new Date(millis) : new Date();
  const confirmed = await confirmSentMessage(message, {
    gmailId: candidate.id!,
    sentAt,
    source: 'Gmail browser — verified in Sent',
    expectedStatuses: ['draft'],
    rfcMessageId: candidate.payload?.headers
      ?.find((header) => header.name.toLowerCase() === 'message-id')
      ?.value.trim(),
  });
  await storeConversationHeaders(
    ownerId,
    message.id,
    candidate.payload?.headers ?? [],
  );
  return { matched: true, confirmed };
}

async function scanNative(
  ownerId: string,
  mailbox: MailboxContext,
  identityKey: string,
  freshSignal: boolean,
  timing: ReturnType<typeof operationTiming>,
  requestCanContinue: () => boolean,
): Promise<NativeSyncResult> {
  const withinScanBudget = createScanBudget();
  const canContinue = () => requestCanContinue() && withinScanBudget();
  const pending = await db
    .select()
    .from(glyphMessages)
    .where(
      and(
        eq(glyphMessages.ownerId, ownerId),
        eq(glyphMessages.deliverySource, 'gmail'),
        isNull(glyphMessages.archivedAt),
        or(
          eq(glyphMessages.status, 'draft'),
          and(eq(glyphMessages.status, 'sent'), isNull(glyphMessages.bodyHtml)),
        ),
      ),
    )
    .orderBy(glyphMessages.status, desc(glyphMessages.createdAt))
    .limit(100);
  const draftCount = pending.filter(
    (message) => message.status === 'draft',
  ).length;
  if (!pending.length) return { confirmed: 0, pending: 0, cacheable: true };
  if (!canContinue())
    return { confirmed: 0, pending: draftCount, cacheable: false };

  if (draftCount)
    return scanNativeDraftPage(
      ownerId,
      mailbox,
      identityKey,
      freshSignal,
      timing,
      pending,
      draftCount,
      canContinue,
    );
  return recoverSentMessageBodies(
    ownerId,
    mailbox,
    timing,
    pending,
    canContinue,
  );
}

function needsRecentHeadCheck(
  identityKey: string,
  freshSignal: boolean,
  pending: GlyphMessage[],
) {
  if (freshSignal) return true;
  const previous = headChecks.get(identityKey);
  if (!previous) return true;
  if (Date.now() - previous.checkedAt >= headRefreshIntervalMs) return true;
  return latestDraftCreatedAt(pending) > previous.latestDraftAt;
}

async function scanNativeDraftPage(
  ownerId: string,
  mailbox: MailboxContext,
  identityKey: string,
  freshSignal: boolean,
  timing: ReturnType<typeof operationTiming>,
  pending: GlyphMessage[],
  draftCount: number,
  canContinue: () => boolean,
): Promise<NativeSyncResult> {
  const [oldestDraft] = await db
    .select({ createdAt: min(glyphMessages.createdAt) })
    .from(glyphMessages)
    .where(
      and(
        eq(glyphMessages.ownerId, ownerId),
        eq(glyphMessages.deliverySource, 'gmail'),
        eq(glyphMessages.status, 'draft'),
        isNull(glyphMessages.archivedAt),
      ),
    );
  if (!oldestDraft?.createdAt)
    return { confirmed: 0, pending: draftCount, cacheable: true };

  // Gmail's date search uses day boundaries. Start one day early, then retain
  // the exact timestamp and token checks in matchesNativeSend.
  const queryAfter = new Date(
    oldestDraft.createdAt.getTime() - 24 * 60 * 60 * 1000,
  )
    .toISOString()
    .slice(0, 10);
  const lease = await acquireNativeSyncLease(ownerId, mailbox, queryAfter);
  if (!lease) {
    if (!freshSignal)
      return { confirmed: 0, pending: draftCount, cacheable: false };
    const head = await scanRecentNativeHead(
      ownerId,
      mailbox,
      identityKey,
      timing,
      pending,
      queryAfter,
      canContinue,
    );
    return {
      confirmed: head.confirmed,
      pending: draftCount - head.confirmed,
      cacheable: false,
    };
  }

  try {
    if (
      lease.pageToken &&
      needsRecentHeadCheck(identityKey, freshSignal, pending)
    ) {
      const head = await scanRecentNativeHead(
        ownerId,
        mailbox,
        identityKey,
        timing,
        pending,
        queryAfter,
        canContinue,
      );
      if (head.confirmed > 0 || head.providerReads > 0 || !canContinue()) {
        await releaseNativeSyncLease(ownerId, lease.leaseToken);
        return {
          confirmed: head.confirmed,
          pending: draftCount - head.confirmed,
          cacheable: false,
        };
      }
    }
    return await readLeasedNativeSentPage(
      ownerId,
      mailbox,
      identityKey,
      timing,
      pending,
      draftCount,
      queryAfter,
      lease,
      canContinue,
    );
  } catch (error) {
    await releaseNativeSyncLease(ownerId, lease.leaseToken);
    throw error;
  }
}

async function scanRecentNativeHead(
  ownerId: string,
  mailbox: MailboxContext,
  identityKey: string,
  timing: ReturnType<typeof operationTiming>,
  pending: GlyphMessage[],
  queryAfter: string,
  canContinue: () => boolean,
) {
  const query = new URLSearchParams({
    q: `in:sent after:${queryAfter.replaceAll('-', '/')}`,
    maxResults: '10',
  });
  const list = await timing.measure('provider', () =>
    userGmailRequest(
      ownerId,
      `/messages?${query}`,
      {},
      mailbox.identity,
      2_000,
    ),
  );
  if (!list.ok) throw new Error(`Gmail Sent check failed (${list.status})`);
  const page = (await list.json()) as { messages?: { id: string }[] };
  const scan = await reconcileNativeSentPage(
    ownerId,
    mailbox,
    timing,
    pending,
    page.messages ?? [],
    canContinue,
  );
  if (scan.complete) markHeadChecked(identityKey, pending);
  return scan;
}

async function readLeasedNativeSentPage(
  ownerId: string,
  mailbox: MailboxContext,
  identityKey: string,
  timing: ReturnType<typeof operationTiming>,
  pending: GlyphMessage[],
  draftCount: number,
  queryAfter: string,
  lease: { pageToken: string | null; leaseToken: string },
  canContinue: () => boolean,
): Promise<NativeSyncResult> {
  const query = new URLSearchParams({
    q: `in:sent after:${queryAfter.replaceAll('-', '/')}`,
    maxResults: '5',
  });
  if (lease.pageToken) query.set('pageToken', lease.pageToken);
  const list = await timing.measure('provider', () =>
    userGmailRequest(
      ownerId,
      `/messages?${query}`,
      {},
      mailbox.identity,
      2_000,
    ),
  );
  if (!list.ok) {
    if (list.status === 400 && lease.pageToken) {
      await advanceNativeSyncPage(ownerId, lease.leaseToken, null);
      return { confirmed: 0, pending: draftCount, cacheable: false };
    }
    throw new Error(`Gmail Sent check failed (${list.status})`);
  }

  const page = (await list.json()) as {
    messages?: { id: string }[];
    nextPageToken?: string;
  };
  const scan = await reconcileNativeSentPage(
    ownerId,
    mailbox,
    timing,
    pending,
    page.messages ?? [],
    canContinue,
  );
  if (!scan.complete) {
    await releaseNativeSyncLease(ownerId, lease.leaseToken);
    return {
      confirmed: scan.confirmed,
      pending: draftCount - scan.confirmed,
      cacheable: false,
    };
  }
  if (!lease.pageToken) markHeadChecked(identityKey, pending);
  const advanced = await advanceNativeSyncPage(
    ownerId,
    lease.leaseToken,
    page.nextPageToken ?? null,
  );
  return {
    confirmed: scan.confirmed,
    pending: draftCount - scan.confirmed,
    cacheable: advanced && !page.nextPageToken,
  };
}

async function reconcileNativeSentPage(
  ownerId: string,
  mailbox: MailboxContext,
  timing: ReturnType<typeof operationTiming>,
  pending: GlyphMessage[],
  candidates: { id: string }[],
  canContinue: () => boolean,
) {
  let providerReads = 0;
  const readCandidate = createHeaderReader(
    (id) => {
      if (!cachedCandidate(mailbox, id)) providerReads++;
      return timing.measure('provider', () =>
        sentCandidate(ownerId, mailbox, id),
      );
    },
    (id) => !!cachedCandidate(mailbox, id),
    5,
    canContinue,
  );
  const matched = new Set<string>();
  let confirmed = 0;
  for (const { id } of candidates) {
    const candidate = await readCandidate(id);
    if (candidate === undefined)
      return { confirmed, providerReads, complete: false };
    if (!candidate) continue;
    confirmed += await reconcileCandidate(
      ownerId,
      mailbox,
      timing,
      pending,
      candidate,
      matched,
    );
  }
  return { confirmed, providerReads, complete: true };
}

async function reconcileCandidate(
  ownerId: string,
  mailbox: MailboxContext,
  timing: ReturnType<typeof operationTiming>,
  pending: GlyphMessage[],
  candidate: SentCandidate,
  matched: Set<string>,
) {
  let confirmed = 0;
  for (const message of pending) {
    if (!eligibleNativeCandidate(message, candidate, matched)) continue;
    const result = await reconcileNativeMatch(
      ownerId,
      mailbox,
      timing,
      message,
      candidate,
    );
    if (!result.matched) continue;
    if (result.confirmed) confirmed++;
    matched.add(message.id);
  }
  return confirmed;
}

async function recoverSentMessageBodies(
  ownerId: string,
  mailbox: MailboxContext,
  timing: ReturnType<typeof operationTiming>,
  pending: GlyphMessage[],
  canContinue: () => boolean,
): Promise<NativeSyncResult> {
  const readCandidate = createHeaderReader(
    (id) =>
      timing.measure('provider', () => sentCandidate(ownerId, mailbox, id)),
    (id) => !!cachedCandidate(mailbox, id),
    5,
    canContinue,
  );
  const matched = new Set<string>();
  let confirmed = 0;
  let complete = true;
  for (const id of candidateIds(pending)) {
    const candidate = await readCandidate(id);
    if (candidate === undefined) {
      complete = false;
      break;
    }
    if (candidate) {
      confirmed += await reconcileCandidate(
        ownerId,
        mailbox,
        timing,
        pending,
        candidate,
        matched,
      );
    }
    if (matched.size === pending.length) break;
  }
  return { confirmed, pending: 0, cacheable: complete };
}

function eligibleNativeCandidate(
  message: GlyphMessage,
  candidate: SentCandidate,
  matched: Set<string>,
) {
  return (
    !matched.has(message.id) &&
    !(message.status === 'sent' && message.gmailId !== candidate.id)
  );
}

function cachedCandidate(mailbox: MailboxContext, id: string) {
  const cached = candidateCache.get(`${mailbox.identity}:${id}`);
  return cached && Date.now() - cached.at < 300_000
    ? cached.candidate
    : undefined;
}

async function sentCandidate(
  ownerId: string,
  mailbox: MailboxContext,
  id: string,
): Promise<SentCandidate | null> {
  const key = `${mailbox.identity}:${id}`;
  const cached = cachedCandidate(mailbox, id);
  if (cached) return cached;
  const result = await userGmailRequest(
    ownerId,
    `/messages/${encodeURIComponent(id)}?format=full`,
    {},
    mailbox.identity,
    2_000,
  );
  if (result.status === 404) return null;
  if (!result.ok)
    throw new Error(`Gmail Sent message check failed (${result.status})`);
  const candidate = (await result.json()) as SentCandidate;
  if (candidateCache.size > 200) candidateCache.clear();
  candidateCache.set(key, { at: Date.now(), candidate });
  return candidate;
}

async function retainDisplayHtml(
  ownerId: string,
  message: GlyphMessage,
  candidate: SentCandidate,
) {
  const links = await db
    .select({ token: glyphLinks.token, url: glyphLinks.url })
    .from(glyphLinks)
    .where(eq(glyphLinks.messageId, message.id));
  const bodyHtml = gmailDisplayHtml(candidate.payload, links);
  if (bodyHtml === null) return;
  await db
    .update(glyphMessages)
    .set({ bodyHtml })
    .where(
      and(
        eq(glyphMessages.id, message.id),
        eq(glyphMessages.ownerId, ownerId),
        isNull(glyphMessages.bodyHtml),
      ),
    );
}
