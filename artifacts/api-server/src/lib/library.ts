import { and, desc, eq, inArray, isNotNull, isNull } from 'drizzle-orm';
import { glyphAttachments } from '@workspace/db';
import { withOwnerTransaction } from './owner-database';
import {
  completeUpload,
  ownedAttachment,
  readAttachment,
  requestUpload,
} from './attachments';
import { ComposerError } from './composer-policy';

export const libraryCategories = ['foundational', 'sales'] as const;
export type LibraryCategory = (typeof libraryCategories)[number];

export async function listLibrary(owner: string) {
  return withOwnerTransaction(owner, (tx) =>
    tx
      .select({
        id: glyphAttachments.id,
        name: glyphAttachments.name,
        size: glyphAttachments.size,
        contentType: glyphAttachments.contentType,
        category: glyphAttachments.libraryCategory,
        createdAt: glyphAttachments.createdAt,
      })
      .from(glyphAttachments)
      .where(
        and(
          eq(glyphAttachments.ownerId, owner),
          inArray(glyphAttachments.libraryCategory, [...libraryCategories]),
          isNotNull(glyphAttachments.generation),
          isNull(glyphAttachments.retiredAt),
        ),
      )
      .orderBy(desc(glyphAttachments.createdAt), desc(glyphAttachments.id))
      .limit(100),
  );
}

export function requestLibraryUpload(
  owner: string,
  input: {
    name: string;
    size: number;
    contentType: string;
    category: LibraryCategory;
  },
) {
  if (!libraryCategories.includes(input.category))
    throw new ComposerError(
      400,
      'Choose foundational documents or sales assets.',
    );
  // Never spread client-supplied identity/storage fields into the reservation.
  const { name, size, contentType } = input;
  return requestUpload(owner, { name, size, contentType }, input.category);
}

async function requireLibraryFile(owner: string, id: string) {
  const file = await ownedAttachment(owner, id);
  if (!libraryCategories.includes(file.libraryCategory as LibraryCategory))
    throw new ComposerError(404, 'Library document not found.');
}

export async function completeLibraryFile(owner: string, id: string) {
  await requireLibraryFile(owner, id);
  const file = await completeUpload(owner, id);
  if (!file)
    throw new ComposerError(
      400,
      'Uploaded file size did not match. Please upload the file again.',
    );
  return file;
}

export async function downloadLibraryFile(owner: string, id: string) {
  await requireLibraryFile(owner, id);
  return readAttachment(owner, id);
}
