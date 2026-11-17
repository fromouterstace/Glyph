import { createHash, randomUUID } from 'node:crypto';
import { and, eq, ne } from 'drizzle-orm';
import { db, glyphMessages, glyphEvents } from '@workspace/db';
import {
  userGmailRequest,
  requireMailboxOwner,
  type MailboxContext,
} from './gmail';
import { createHeaderReader, scanHeaderPage } from './reply-header-scan';
import { storeLabelMessage } from './gmail-label-storage';
import type { LabelMessage } from './gmail-label-parser';
import { storeConversationHeaders } from './conversation-storage';
import { syncConversationHeaders } from './conversation-sync';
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
export async function syncReplies(ownerId: string): Promise<ReplySyncResult> {
  const mailbox = await requireMailboxOwner(ownerId);
  const identityKey = `${mailbox.identity}:${ownerId}`;
  const cached = results.get(identityKey);
  if (cached && Date.now() - cached.at < 25_000)
    return { ...cached.value, repliesDetected: 0 };
  const existing = flights.get(identityKey);
  if (existing) return existing;
  const job = scanReplies(ownerId, mailbox);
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
): Promise<ReplySyncResult> {
  const result: ReplySyncResult = {
    repliesDetected: 0,
    replyCheckPartial: false,
    replyCheckError: null,
  };
  const readHeader = createHeaderReader(
    (id) => metadata(ownerId, id, mailbox.identity),
    (id) => {
      const cached = metadataCache.get(`${mailbox.identity}:${id}`);
      return !!cached && Date.now() - cached.at < 300_000;
    },
  );
  try {
    const conversationSync = await syncConversationHeaders(ownerId);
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
        return result;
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
    // Inspect headers only. Transport is Gmail; matching is provider-neutral.
    // Bounded, explicitly disclosed scan: newest 100 received messages / 30 days.
    // Partial scans are reported, never presented as "no replies exist".
    let pageToken: string | undefined;
    for (let page = 0; page < 2; page++) {
      const query = new URLSearchParams({
        q: 'newer_than:30d -in:sent -in:drafts',
        maxResults: '50',
      });
      if (pageToken) query.set('pageToken', pageToken);
      const response = await userGmailRequest(
        ownerId,
        `/messages?${query}`,
        {},
        mailbox.identity,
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
          result.repliesDetected += await recordReplies(
            [candidate],
            originals,
            mailbox,
            ownerId,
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
    result.replyCheckError =
      error instanceof Error
        ? error.message
        : 'Reply detection failed. Retry sync.';
    result.replyCheckPartial = true;
  }
  return result;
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
    const inserted = await db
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
    detected += inserted.length;
  }
  return detected;
}
