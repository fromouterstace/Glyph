import { randomUUID } from 'node:crypto';
import type { File as StorageFile } from '@google-cloud/storage';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import {
  glyphAttachments,
  glyphMessages,
  glyphMessageAttachments,
} from '@workspace/db';
import { withOwnerTransaction, type OwnerTransaction } from './owner-database';
import { ObjectStorageService } from './objectStorage';
import { secureFileContent } from './file-security';
import { requireFileScanner } from './cloudmersive-client';
import {
  ComposerError,
  validateAttachmentInput,
  validateAttachmentTotal,
} from './composer-policy';

const storage = new ObjectStorageService();
type Tx = OwnerTransaction;
type AttachmentRow = typeof glyphAttachments.$inferSelect;
export const attachmentView = (row: AttachmentRow) => ({
  id: row.id,
  name: row.name,
  size: row.size,
  contentType: row.contentType,
});
export function withComposerLock<T>(
  owner: string,
  work: (tx: Tx) => Promise<T>,
) {
  return withOwnerTransaction(owner, async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`glyph-files:${owner}`}, 0))`,
    );
    return work(tx);
  });
}
export async function ownedAttachment(
  owner: string,
  id: string,
  client?: Tx,
): Promise<AttachmentRow> {
  if (!client)
    return withOwnerTransaction(owner, (tx) => ownedAttachment(owner, id, tx));
  const [row] = await client
    .select()
    .from(glyphAttachments)
    .where(
      and(
        eq(glyphAttachments.ownerId, owner),
        eq(glyphAttachments.id, id),
        isNull(glyphAttachments.retiredAt),
      ),
    );
  if (!row) throw new ComposerError(404, 'Attachment not found.');
  return row;
}
export async function attachmentMetadata(tx: Tx, owner: string, ids: string[]) {
  if (!ids.length) return [];
  const rows = await tx
    .select()
    .from(glyphAttachments)
    .where(
      and(
        eq(glyphAttachments.ownerId, owner),
        inArray(glyphAttachments.id, ids),
        isNull(glyphAttachments.retiredAt),
      ),
    );
  if (rows.length !== ids.length || rows.some((row) => !row.generation))
    throw new ComposerError(
      400,
      'An attachment is unavailable or has not finished uploading.',
    );
  const files = ids.map((id) =>
    attachmentView(rows.find((row) => row.id === id)!),
  );
  validateAttachmentTotal(files);
  return files;
}
export async function syncMessageAttachmentLinks(
  tx: Tx,
  owner: string,
  messageId: string,
  files: ReturnType<typeof attachmentView>[],
) {
  const retiredAt = new Date();
  await tx
    .update(glyphMessageAttachments)
    .set({ retiredAt })
    .where(
      and(
        eq(glyphMessageAttachments.ownerId, owner),
        eq(glyphMessageAttachments.messageId, messageId),
        isNull(glyphMessageAttachments.retiredAt),
      ),
    );
  for (const [position, file] of files.entries()) {
    await tx
      .insert(glyphMessageAttachments)
      .values({
        ownerId: owner,
        messageId,
        attachmentId: file.id,
        position,
      })
      .onConflictDoUpdate({
        target: [
          glyphMessageAttachments.ownerId,
          glyphMessageAttachments.messageId,
          glyphMessageAttachments.attachmentId,
        ],
        set: { position, retiredAt: null },
      });
  }
}

// Reconcile one legacy JSON-backed message at a time. This is deliberately not
// called at startup or by an HTTP route; production backfill requires a separate
// bounded operational authorization after the expanded schema is published.
export async function backfillMessageAttachmentAssociations(
  owner: string,
  messageId: string,
) {
  return withComposerLock(owner, async (tx) => {
    const [message] = await tx
      .select({ attachments: glyphMessages.attachments })
      .from(glyphMessages)
      .where(
        and(eq(glyphMessages.ownerId, owner), eq(glyphMessages.id, messageId)),
      );
    if (!message) throw new ComposerError(404, 'Message not found.');
    const stored = message.attachments;
    if (
      !Array.isArray(stored) ||
      stored.length > 10 ||
      stored.some(
        (file) =>
          !file ||
          typeof file.id !== 'string' ||
          typeof file.name !== 'string' ||
          typeof file.size !== 'number' ||
          typeof file.contentType !== 'string',
      )
    )
      throw new ComposerError(409, 'Stored attachment metadata is invalid.');
    const files = await attachmentMetadata(
      tx,
      owner,
      stored.map((file) => file.id),
    );
    if (
      files.some(
        (file, position) =>
          file.name !== stored[position].name ||
          file.size !== stored[position].size ||
          file.contentType !== stored[position].contentType,
      )
    )
      throw new ComposerError(
        409,
        'Stored attachment metadata does not match the retained file.',
      );
    await syncMessageAttachmentLinks(tx, owner, messageId, files);
    return files.length;
  });
}
export async function requestUpload(
  owner: string,
  input: { name: string; size: number; contentType: string },
  libraryCategory?: 'foundational' | 'sales',
) {
  validateAttachmentInput(input);
  requireFileScanner();
  const uploadUrl = await storage.getObjectEntityUploadURL();
  return withComposerLock(owner, async (tx) => {
    const [usage] = await tx
      .select({
        bytes: sql<number>`coalesce(sum(${glyphAttachments.size}), 0)::float8`,
        count: sql<number>`count(*)::int`,
      })
      .from(glyphAttachments)
      .where(eq(glyphAttachments.ownerId, owner));
    if (usage.bytes + input.size > 100 * 1024 * 1024 || usage.count >= 100)
      throw new ComposerError(
        409,
        'The 100 MiB or 100-file retention limit was reached. Stored attachments are preserved when removed.',
      );
    const [row] = await tx
      .insert(glyphAttachments)
      .values({
        ...input,
        contentType: input.contentType.toLowerCase(),
        id: randomUUID(),
        ownerId: owner,
        libraryCategory: libraryCategory ?? null,
        objectPath: storage.normalizeObjectEntityPath(uploadUrl),
      })
      .returning();
    return { attachment: attachmentView(row), uploadUrl };
  });
}
async function loadPinnedContent(
  file: StorageFile,
  generation: string,
  size: number,
) {
  try {
    const pinned = file.bucket.file(file.name, { generation });
    const [content] = await pinned.download({
      start: 0,
      end: size,
      decompress: false,
    });
    if (content.length !== size)
      throw new ComposerError(
        409,
        'The stored file size changed. Upload it again.',
      );
    return content;
  } catch (error) {
    if (error instanceof ComposerError) throw error;
    throw new ComposerError(
      503,
      'The attachment could not be loaded. Retry or upload it again.',
    );
  }
}

export async function completeUpload(owner: string, id: string) {
  const pending = await ownedAttachment(owner, id);
  if (pending.generation) return attachmentView(pending);
  const file = await storage.getObjectEntityFile(pending.objectPath);
  const [metadata] = await file.getMetadata();
  let inspectionError: string | null = null;
  if (Number(metadata.size) === pending.size && metadata.generation) {
    try {
      await secureFileContent({
        ...pending,
        owner,
        generation: String(metadata.generation),
        load: () =>
          loadPinnedContent(file, String(metadata.generation), pending.size),
      });
    } catch (error) {
      if (!(error instanceof ComposerError) || error.status !== 400)
        throw error;
      inspectionError = error.message;
    }
  }
  const result = await withComposerLock(owner, async (tx) => {
    const row = await ownedAttachment(owner, id, tx);
    if (row.generation) return attachmentView(row);
    if (inspectionError) {
      await tx
        .update(glyphAttachments)
        .set({ retiredAt: new Date() })
        .where(eq(glyphAttachments.id, id));
      return { rejection: inspectionError };
    }
    if (Number(metadata.size) !== row.size || !metadata.generation) {
      await tx
        .update(glyphAttachments)
        .set({ retiredAt: new Date() })
        .where(eq(glyphAttachments.id, id));
      return null;
    }
    const [saved] = await tx
      .update(glyphAttachments)
      .set({ generation: String(metadata.generation) })
      .where(eq(glyphAttachments.id, id))
      .returning();
    return attachmentView(saved);
  });
  // Retain rejected content privately; never publish it or delete existing files.
  if (result && 'rejection' in result)
    throw new ComposerError(400, result.rejection);
  // Commit quarantine before cleanup; never hold an owner transaction across
  // object-storage I/O. Cleanup failure remains explicit and cannot make an
  // invalid upload downloadable or attachable again.
  if (result === null) await file.delete({ ignoreNotFound: true });
  return result;
}
export async function readAttachment(owner: string, id: string) {
  const row = await ownedAttachment(owner, id);
  if (!row.generation)
    throw new ComposerError(409, 'Attachment upload is incomplete.');
  try {
    const content = await secureFileContent({
      ...row,
      owner,
      generation: row.generation,
      load: async () =>
        loadPinnedContent(
          await storage.getObjectEntityFile(row.objectPath),
          row.generation!,
          row.size,
        ),
    });
    return { name: row.name, contentType: row.contentType, content };
  } catch (error) {
    if (error instanceof ComposerError) throw error;
    throw new ComposerError(
      503,
      'The attachment could not be loaded. Retry or upload it again.',
    );
  }
}
export async function retireUnusedAttachment(owner: string, id: string) {
  return withComposerLock(owner, async (tx) => {
    await ownedAttachment(owner, id, tx);
    const [used] = await tx
      .select({ id: glyphMessages.id })
      .from(glyphMessages)
      .where(
        and(
          eq(glyphMessages.ownerId, owner),
          sql`${glyphMessages.attachments} @> ${JSON.stringify([{ id }])}::jsonb`,
        ),
      )
      .limit(1);
    if (used)
      throw new ComposerError(
        409,
        'This attachment is retained by a saved or archived draft and cannot be retired.',
      );
    await tx
      .update(glyphAttachments)
      .set({ retiredAt: new Date() })
      .where(eq(glyphAttachments.id, id));
  });
}
