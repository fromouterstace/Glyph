import { createHash, randomUUID } from 'node:crypto';
import { and, eq, ne } from 'drizzle-orm';
import {
  db,
  glyphDiscordDeliveries,
  glyphMessages,
  glyphEvents,
} from '@workspace/db';
import {
  userGmailRequest,
  requireMailboxOwner,
  type MailboxContext,
} from './gmail';
import {
  createHeaderReader,
  createScanBudget,
  scanHeaderPage,
} from './reply-header-scan';
import { operationTiming } from './operation-timing';
import { storeLabelMessage } from './gmail-label-storage';
import type { LabelMessage } from './gmail-label-parser';
import { storeConversationHeaders } from './conversation-storage';
import { syncConversationHeaders } from './conversation-sync';
import { isDiscordWebhookConfigured } from './discord-provider';
import {
  headerValue,
  matchReply,
  messageIds,
  type ReplyCandidate,
  type ReplyOriginal,
} from './reply-matching';

export type ReplySyncResult = {
  repliesDetected: number;
  replyCheckPartial: boolean;
  replyCheckError: string | null;
};
const results = new Map<string, { at: number; value: ReplySyncResult }>();
const flights = new Map<string, Promise<ReplySyncResult>>();
const metadataCache = new Map<string, { at: number; value: ReplyCandidate }>();
const wantedHeaders = [
  'Message-ID',
  'In-Reply-To',
  'References',
  'From',
  'To',
  'Cc',
  'Auto-Submitted',
  'Precedence',
  'X-Autoreply',
  'X-Autorespond',
  'Content-Type',
];

async function metadata(
  ownerId: string,
  id: string,
  mailboxIdentity: string,
): Promise<ReplyCandidate> {
  const cacheKey = `${mailboxIdentity}:${id}`;
  const cached = metadataCache.get(cacheKey);
  if (cached && Date.now() - cached.at < 300_000) return cached.value;
  const query = new URLSearchParams({ format: 'metadata' });
  for (const name of wantedHeaders) query.append('metadataHeaders', name);
  const response = await userGmailRequest(
    ownerId,
    `/messages/${encodeURIComponent(id)}?${query}`,
    {},
    mailboxIdentity,
    2_000,
  );
  if (!response.ok)
    throw new Error(
      `Gmail reply-header check failed (${response.status}). Retry sync.`,
    );
  const value = (await response.json()) as ReplyCandidate;
  if (metadataCache.size > 1000) metadataCache.clear();
  metadataCache.set(cacheKey, { at: Date.now(), value });
  return value;
}
export async function syncReplies(
  ownerId: string,
  canContinue = () => true,
): Promise<ReplySyncResult> {
  const timing = operationTiming('reply_sync');
  let ok = false;
  try {
    const result = await ownedReplies(ownerId, timing, canContinue);
    ok = !result.replyCheckError;
    return result;
  } finally {
    timing.finish(ok);
  }
}

async function ownedReplies(
  ownerId: string,
  timing: ReturnType<typeof operationTiming>,
  canContinue: () => boolean,
): Promise<ReplySyncResult> {
  const mailbox = await timing.measure('mailbox', () =>
    requireMailboxOwner(ownerId),
  );
  const identityKey = `${mailbox.identity}:${ownerId}`;
  const cached = results.get(identityKey);
  if (cached && Date.now() - cached.at < 25_000)
    return { ...cached.value, repliesDetected: 0 };
  const existing = flights.get(identityKey);
  if (existing) return existing;
  // A native scan may already have spent the request budget. Do not start
  // another scan or cache this skipped check as a completed scan.
  if (!canContinue())
    return {
      repliesDetected: 0,
      replyCheckPartial: true,
      replyCheckError: null,
    };
  const job = scanReplies(ownerId, mailbox, timing, canContinue);
  flights.set(identityKey, job);
  try {
    const value = await job;
    if (results.size > 1000) results.clear();
    results.set(identityKey, { at: Date.now(), value });
    return value;
  } finally {
    flights.delete(identityKey);
  }
}
async function scanReplies(
  ownerId: string,
  mailbox: MailboxContext,
  timing: ReturnType<typeof operationTiming>,
  requestCanContinue: () => boolean,
): Promise<ReplySyncResult> {
  const withinScanBudget = createScanBudget();
  const canContinue = () => requestCanContinue() && withinScanBudget();
  const result: ReplySyncResult = {
    repliesDetected: 0,
    replyCheckPartial: false,
    replyCheckError: null,
  };
  const readHeader = createHeaderReader(
    (id) =>
      timing.measure('provider', () => metadata(ownerId, id, mailbox.identity)),
    (id) => {
      const cached = metadataCache.get(`${mailbox.identity}:${id}`);
      return !!cached && Date.now() - cached.at < 300_000;
    },
    20,
    canContinue,
  );
  try {
    const conversationSync = await timing.measure('conversation', () =>
      syncConversationHeaders(ownerId, canContinue),
    );
    result.replyCheckPartial = conversationSync.mayHaveMore;
    const originals = await db
      .select()
      .from(glyphMessages)
      .where(
        and(
          eq(glyphMessages.ownerId, ownerId),
          eq(glyphMessages.status, 'sent'),
          ne(glyphMessages.deliverySource, 'import'),
        ),
      );
    if (!originals.length) return result;
    // Older native records used a temporary local ID before reply detection
    // existed. Recover the real RFC Message-ID without reading email bodies.
    if (
      !(await recoverNativeReferences(ownerId, originals, readHeader, result))
    )
      return result;
    // Inspect headers only. Transport is Gmail; matching is provider-neutral.
    // Bounded, explicitly disclosed scan: newest 100 received messages / 30 days.
    // Partial scans are reported, never presented as "no replies exist".
    let pageToken: string | undefined;
    for (let page = 0; page < 2; page++) {
      if (!canContinue()) {
        result.replyCheckPartial = true;
        return result;
      }
      const query = new URLSearchParams({
        q: 'newer_than:30d -in:sent -in:drafts',
        maxResults: '50',
      });
      if (pageToken) query.set('pageToken', pageToken);
      const response = await timing.measure('provider', () =>
        userGmailRequest(
          ownerId,
          `/messages?${query}`,
          {},
          mailbox.identity,
          2_000,
        ),
      );
      if (!response.ok)
        throw new Error(
          `Gmail reply search failed (${response.status}). Retry sync.`,
        );
      const listed = (await response.json()) as {
        messages?: { id: string }[];
        nextPageToken?: string;
      };
      const ids = listed.messages ?? [];
      const complete = await scanHeaderPage(
        ids.map(({ id }) => id),
        readHeader,
        async (candidate) => {
          result.repliesDetected += await timing.measure('storage', () =>
            recordReplies([candidate], originals, mailbox, ownerId),
          );
        },
      );
      if (!complete) {
        result.replyCheckPartial = true;
        return result;
      }
      pageToken = listed.nextPageToken;
      if (!pageToken) break;
    }
    if (pageToken) result.replyCheckPartial = true;
  } catch (error) {
    result.replyCheckError = replyScanError(error);
    result.replyCheckPartial = true;
  }
  return result;
}

function replyScanError(error: unknown) {
  return error instanceof Error
    ? error.message
    : 'Reply detection failed. Retry sync.';
}

async function recoverNativeReferences(
  ownerId: string,
  originals: (typeof glyphMessages.$inferSelect)[],
  readHeader: (id: string) => Promise<ReplyCandidate | null | undefined>,
  result: ReplySyncResult,
) {
  const unresolved = originals.filter((m) =>
    m.rfcMessageId.endsWith('@glyph.native'),
  );
  if (unresolved.length > 50) result.replyCheckPartial = true;
  for (const original of unresolved.slice(0, 50)) {
    if (!original.gmailId) {
      result.replyCheckPartial = true;
      continue;
    }
    const sent = await readHeader(original.gmailId);
    if (!sent) {
      result.replyCheckPartial = true;
      return false;
    }
    const id = headerValue(sent.payload?.headers ?? [], 'message-id');
    if (messageIds(id).length !== 1) {
      result.replyCheckPartial = true;
      continue;
    }
    await db
      .update(glyphMessages)
      .set({ rfcMessageId: id })
      .where(
        and(
          eq(glyphMessages.id, original.id),
          eq(glyphMessages.ownerId, ownerId),
        ),
      );
    original.rfcMessageId = id;
  }
  return true;
}

export async function recordReplies(
  candidates: ReplyCandidate[],
  originals: ReplyOriginal[],
  mailbox: MailboxContext,
  ownerId: string,
) {
  let detected = 0;
  for (const candidate of candidates) {
    const original = matchReply(candidate, originals, mailbox.email);
    if (!original) continue;
    const [stored] = await db
      .select({ id: glyphMessages.id })
      .from(glyphMessages)
      .where(
        and(
          eq(glyphMessages.ownerId, ownerId),
          eq(glyphMessages.gmailId, candidate.id),
        ),
      )
      .limit(1);
    if (stored) {
      await storeConversationHeaders(
        ownerId,
        stored.id,
        candidate.payload?.headers ?? [],
      );
    } else {
      // Persist correspondence as well as the signal; only fetch bodies after a reference match.
      const response = await userGmailRequest(
        ownerId,
        `/messages/${encodeURIComponent(candidate.id)}?format=full`,
        {},
        mailbox.identity,
      );
      if (!response.ok)
        throw new Error(
          `Gmail reply import failed (${response.status}). Retry sync.`,
        );
      const full = (await response.json()) as LabelMessage;
      if (
        full.id !== candidate.id ||
        matchReply(full, originals, mailbox.email)?.id !== original.id
      )
        throw new Error(
          'Gmail reply content did not match its verified references. Retry sync.',
        );
      await storeLabelMessage(ownerId, mailbox, full);
    }
    const fingerprint = createHash('sha256')
      .update(
        `reply:${mailbox.replyIdentity ?? mailbox.identity}:${ownerId}:${candidate.id}`,
      )
      .digest('hex');
    await db.transaction(async (tx) => {
      const inserted = await tx
        .insert(glyphEvents)
        .values({
          id: randomUUID(),
          messageId: original.id,
          type: 'reply',
          automated: false,
          source: 'Email reply — standard Message-ID reference',
          fingerprint,
          occurredAt: new Date(Number(candidate.internalDate)),
        })
        .onConflictDoNothing()
        .returning({ id: glyphEvents.id });
      if (
        inserted.length &&
        process.env.NODE_ENV === 'production' &&
        isDiscordWebhookConfigured()
      ) {
        await tx
          .insert(glyphDiscordDeliveries)
          .values({ eventId: inserted[0].id })
          .onConflictDoNothing();
      }
      detected += inserted.length;
    });
  }
  return detected;
}
