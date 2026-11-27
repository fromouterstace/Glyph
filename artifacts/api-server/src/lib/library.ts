import { and, desc, eq, inArray, isNotNull, isNull, or } from 'drizzle-orm';
import { glyphAttachments } from '@workspace/db';
import { withOwnerTransaction } from './owner-database';
import { withSharedReadTransaction } from './shared-read-database';
import {
  completeUpload,
  ownedAttachment,
  readAttachment,
  requestUpload,
} from './attachments';
import { ComposerError } from './composer-policy';

export const libraryCohorts = [
  'inbound_copy',
  'outbound_copy',
  'sequitor_copy',
  'other',
] as const;
export const libraryCategories = [
  'foundational',
  'sales',
  ...libraryCohorts,
] as const;
export type LibraryCategory = (typeof libraryCategories)[number];
type LibraryCohort = (typeof libraryCohorts)[number];

export async function listLibrary(owner: string, shared = false) {
  const read = shared ? withSharedReadTransaction : withOwnerTransaction;
  return read(owner, (tx) =>
    tx
      .select({
        id: glyphAttachments.id,
        ownerId: glyphAttachments.ownerId,
        name: glyphAttachments.name,
        size: glyphAttachments.size,
        contentType: glyphAttachments.contentType,
        category: glyphAttachments.libraryCategory,
        cohort: glyphAttachments.libraryCohort,
        createdAt: glyphAttachments.createdAt,
      })
      .from(glyphAttachments)
      .where(
        and(
          shared ? undefined : eq(glyphAttachments.ownerId, owner),
          or(
            inArray(glyphAttachments.libraryCategory, [
              'foundational',
              'sales',
            ]),
            inArray(glyphAttachments.libraryCohort, [...libraryCohorts]),
          ),
          isNotNull(glyphAttachments.generation),
          isNull(glyphAttachments.retiredAt),
        ),
      )
      .orderBy(desc(glyphAttachments.createdAt), desc(glyphAttachments.id))
      .then((files) =>
        files.map(({ ownerId, ...file }) => ({
          ...file,
          canEdit: ownerId === owner,
          category:
            (file.cohort as LibraryCohort | null) ??
            (file.category as 'foundational' | 'sales'),
        })),
      ),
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
    throw new ComposerError(400, 'Choose a supported Library cohort.');
  // Never spread client-supplied identity/storage fields into the reservation.
  const { name, size, contentType } = input;
  const cohort = libraryCohorts.includes(input.category as LibraryCohort)
    ? (input.category as LibraryCohort)
    : undefined;
  const category = input.category === 'foundational' ? 'foundational' : 'sales';
  return requestUpload(owner, { name, size, contentType }, category, cohort);
}

async function requireLibraryFile(owner: string, id: string) {
  const file = await ownedAttachment(owner, id);
  if (
    !libraryCategories.includes(
      (file.libraryCohort ?? file.libraryCategory) as LibraryCategory,
    )
  )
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

export async function downloadSharedLibraryFile(viewerId: string, id: string) {
  const [file] = await withSharedReadTransaction(viewerId, (tx) =>
    tx
      .select({ ownerId: glyphAttachments.ownerId })
      .from(glyphAttachments)
      .where(
        and(
          eq(glyphAttachments.id, id),
          isNull(glyphAttachments.retiredAt),
          isNotNull(glyphAttachments.generation),
          or(
            inArray(glyphAttachments.libraryCategory, [
              'foundational',
              'sales',
            ]),
            inArray(glyphAttachments.libraryCohort, [...libraryCohorts]),
          ),
        ),
      )
      .limit(1),
  );
  if (!file) throw new ComposerError(404, 'Library document not found.');
  // Resolve and revalidate the pinned generation through the existing reader.
  return downloadLibraryFile(file.ownerId, id);
}
