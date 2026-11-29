import { and, eq, inArray } from 'drizzle-orm';
import { db, glyphLabelImports, glyphMessages } from '@workspace/db';
import {
  requireMailboxOwner,
  userGmailRequest,
  type MailboxContext,
} from './gmail';
import { storeLabelMessage } from './gmail-label-storage';
import type { LabelMessage } from './gmail-label-parser';
import { operationTiming } from './operation-timing';

const flights = new Map<string, Promise<unknown>>();
// Only successful, fully stored imports qualify. No message content is cached.
// Identity-scoped and short-lived so reconnects and legacy HTML repair still work.
const completed = new Map<string, number>();
const completedTtlMs = 5 * 60_000;
// Keep synchronous provider/storage work small; the durable cursor drains
// subsequent pages without parallelizing reads or weakening owner checks.
const pageSize = 5;
async function importedIds(ownerId: string, ids: string[]) {
  if (!ids.length) return new Set<string | null>();
  const rows = await db
    .select({ gmailId: glyphMessages.gmailId })
    .from(glyphMessages)
    .where(
      and(
        eq(glyphMessages.ownerId, ownerId),
        eq(glyphMessages.deliverySource, 'import'),
        inArray(glyphMessages.gmailId, ids),
      ),
    );
  return new Set(rows.map((row) => row.gmailId));
}
const isCoolingDown = (
  state: { mailboxIdentity: string; lastSyncedAt: Date | null } | undefined,
  identity: string,
) =>
  state?.mailboxIdentity === identity &&
  state.lastSyncedAt !== null &&
  Date.now() - state.lastSyncedAt.getTime() < 50_000;
export async function labelImportStatus(ownerId: string) {
  const [row] = await db
    .select()
    .from(glyphLabelImports)
    .where(eq(glyphLabelImports.ownerId, ownerId));
  return {
    status: row?.status ?? 'pending',
    lastSyncedAt: row?.lastSyncedAt?.toISOString() ?? null,
  };
}

async function gmailJson<T>(
  ownerId: string,
  mailbox: MailboxContext,
  path: string,
): Promise<T> {
  const response = await userGmailRequest(ownerId, path, {}, mailbox.identity);
  if (response.status === 400 && path.includes('pageToken=')) {
    await db
      .update(glyphLabelImports)
      .set({ pageToken: null })
      .where(eq(glyphLabelImports.ownerId, ownerId));
  }
  if (!response.ok)
    throw new Error(`Gmail label import unavailable (${response.status}).`);
  return response.json() as Promise<T>;
}

async function prepareLabelScan(
  ownerId: string,
  mailbox: MailboxContext,
  old: typeof glyphLabelImports.$inferSelect | undefined,
  found: boolean,
) {
  await db
    .insert(glyphLabelImports)
    .values({
      ownerId,
      mailboxIdentity: mailbox.identity,
      status: found ? 'syncing' : 'label_missing',
    })
    .onConflictDoUpdate({
      target: glyphLabelImports.ownerId,
      set: {
        mailboxIdentity: mailbox.identity,
        status: found ? 'syncing' : 'label_missing',
        pageToken:
          found && old?.mailboxIdentity === mailbox.identity
            ? old.pageToken
            : null,
        lastSyncedAt:
          old?.mailboxIdentity === mailbox.identity ? old.lastSyncedAt : null,
      },
    });
}

async function importOne(
  ownerId: string,
  mailbox: MailboxContext,
  id: string,
  labelId: string,
  timing: ReturnType<typeof operationTiming>,
) {
  const message = await timing.measure('provider', () =>
    gmailJson<LabelMessage>(
      ownerId,
      mailbox,
      `/messages/${encodeURIComponent(id)}?format=full`,
    ),
  );
  if (
    !message.labelIds?.includes(labelId) ||
    message.labelIds.includes('DRAFT')
  )
    return;
  // Revalidate after remote reads, before committing private mailbox data.
  const current = await timing.measure('mailbox', () =>
    requireMailboxOwner(ownerId),
  );
  if (current.identity !== mailbox.identity)
    throw new Error('Gmail connection changed during label import.');
  await timing.measure('storage', () =>
    storeLabelMessage(ownerId, mailbox, message),
  );
  if (completed.size >= 2_000) completed.clear();
  completed.set(
    `${ownerId}:${mailbox.identity}:${id}`,
    Date.now() + completedTtlMs,
  );
}

async function importPage(
  ownerId: string,
  timing: ReturnType<typeof operationTiming>,
) {
  const mailbox = await timing.measure('mailbox', () =>
    requireMailboxOwner(ownerId),
  );
  const [old] = await db
    .select()
    .from(glyphLabelImports)
    .where(eq(glyphLabelImports.ownerId, ownerId));
  if (isCoolingDown(old, mailbox.identity)) return labelImportStatus(ownerId);
  const label = await findGlyphLabel(ownerId, mailbox, timing);
  await prepareLabelScan(ownerId, mailbox, old, !!label);
  if (!label) return labelImportStatus(ownerId);
  const params = new URLSearchParams({
    labelIds: label.id,
    maxResults: String(pageSize),
    q: '-in:drafts',
  });
  if (old?.mailboxIdentity === mailbox.identity && old.pageToken)
    params.set('pageToken', old.pageToken);
  const page = await timing.measure('provider', () =>
    gmailJson<{
      messages?: { id: string }[];
      nextPageToken?: string;
    }>(ownerId, mailbox, `/messages?${params}`),
  );
  // Never truncate an oversized provider page and then advance its cursor:
  // that would silently skip the omitted messages.
  if ((page.messages?.length ?? 0) > pageSize)
    throw new Error('Gmail label import exceeded the requested page size.');
  await importLabelPageMessages(
    ownerId,
    mailbox,
    page.messages ?? [],
    label.id,
    timing,
  );
  await db
    .update(glyphLabelImports)
    .set({
      pageToken: page.nextPageToken ?? null,
      status: page.nextPageToken ? 'syncing' : 'synced',
      lastSyncedAt: new Date(Date.now()),
    })
    .where(
      and(
        eq(glyphLabelImports.ownerId, ownerId),
        eq(glyphLabelImports.mailboxIdentity, mailbox.identity),
      ),
    );
  return labelImportStatus(ownerId);
}

async function findGlyphLabel(
  ownerId: string,
  mailbox: MailboxContext,
  timing: ReturnType<typeof operationTiming>,
) {
  const labels = await timing.measure('provider', () =>
    gmailJson<{ labels?: { id: string; name: string }[] }>(
      ownerId,
      mailbox,
      '/labels',
    ),
  );
  const matches = (labels.labels ?? []).filter(
    (label) => label.name.toLowerCase() === 'glyph',
  );
  if (matches.length > 1)
    throw new Error('More than one Glyph label was returned.');
  return matches[0];
}

async function importLabelPageMessages(
  ownerId: string,
  mailbox: MailboxContext,
  rows: { id: string }[],
  labelId: string,
  timing: ReturnType<typeof operationTiming>,
) {
  const ids = rows.map((row) => row.id);
  const imported = await importedIds(ownerId, ids);
  for (const row of rows) {
    const key = `${ownerId}:${mailbox.identity}:${row.id}`;
    if (imported.has(row.id) && (completed.get(key) ?? 0) > Date.now())
      continue;
    await importOne(ownerId, mailbox, row.id, labelId, timing);
  }
}

export async function syncLabelImport(ownerId: string) {
  const existing = flights.get(ownerId);
  if (existing) return existing;
  const timing = operationTiming('label_import');
  let ok = false;
  const job = importPage(ownerId, timing);
  flights.set(ownerId, job);
  try {
    const result = await job;
    ok = true;
    return result;
  } catch (error) {
    await db
      .update(glyphLabelImports)
      .set({ status: 'error' })
      .where(eq(glyphLabelImports.ownerId, ownerId));
    throw error;
  } finally {
    timing.finish(ok);
    flights.delete(ownerId);
  }
}
