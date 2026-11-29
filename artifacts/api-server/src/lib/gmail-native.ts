import { and, desc, eq, isNull, or } from 'drizzle-orm';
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
const scans = new Map<
  string,
  { at: number; result: { confirmed: number; pending: number } }
>();
const inFlight = new Map<
  string,
  Promise<{ confirmed: number; pending: number }>
>();
const candidateCache = new Map<
  string,
  { at: number; candidate: SentCandidate }
>();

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
    return result;
  } finally {
    timing.finish(ok);
  }
}

async function ownedSync(
  ownerId: string,
  freshSignal: boolean,
  timing: ReturnType<typeof operationTiming>,
  canContinue: () => boolean,
) {
  const mailbox = await timing.measure('mailbox', () =>
    requireMailboxOwner(ownerId),
  );
  const identityKey = `${mailbox.identity}:${ownerId}`;
  const previous = scans.get(identityKey);
  if (previous && Date.now() - previous.at < (freshSignal ? 5_000 : 25_000))
    return previous.result;
  const running = inFlight.get(identityKey);
  if (running) return running;
  const task = scanNative(ownerId, mailbox, timing, canContinue);
  inFlight.set(identityKey, task);
  try {
    const result = await task;
    if (scans.size > 1000) scans.clear();
    scans.set(identityKey, { at: Date.now(), result });
    return result;
  } finally {
    inFlight.delete(identityKey);
  }
}

async function candidateIds(
  ownerId: string,
  mailbox: MailboxContext,
  pending: GlyphMessage[],
) {
  const needsSendCheck = pending.some((message) => message.status === 'draft');
  const ids = needsSendCheck
    ? []
    : pending
        .filter((message) => message.status === 'sent' && message.gmailId)
        .slice(0, 25)
        .map((message) => message.gmailId!);
  if (needsSendCheck) {
    const list = await userGmailRequest(
      ownerId,
      '/messages?q=in%3Asent%20newer_than%3A7d&maxResults=25',
      {},
      mailbox.identity,
      2_000,
    );
    if (!list.ok) throw new Error(`Gmail Sent check failed (${list.status})`);
    const rows = (await list.json()) as { messages?: { id: string }[] };
    ids.push(...(rows.messages ?? []).map((row) => row.id));
  }
  return [...new Set(ids)];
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
  timing: ReturnType<typeof operationTiming>,
  requestCanContinue: () => boolean,
) {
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
  if (!pending.length) return { confirmed: 0, pending: 0 };
  if (!canContinue()) return { confirmed: 0, pending: draftCount };
  const ids = await timing.measure('provider', () =>
    candidateIds(ownerId, mailbox, pending),
  );
  // Revisit cached candidates without spending another provider read so later
  // syncs advance through the full provider page, never truncate its IDs.
  const readCandidate = createHeaderReader(
    (id) =>
      timing.measure('provider', () => sentCandidate(ownerId, mailbox, id)),
    (id) => !!cachedCandidate(mailbox, id),
    5,
    canContinue,
  );
  let confirmed = 0;
  const matched = new Set<string>();
  for (const id of ids) {
    const candidate = await readCandidate(id);
    if (candidate === undefined) break;
    if (!candidate) continue;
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
    if (matched.size === pending.length) break;
  }
  return { confirmed, pending: draftCount - confirmed };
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
  if (!result.ok) return null;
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
