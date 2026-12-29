import type {
  Attachment,
  AttachmentUpload,
  LibraryUploadInput,
  LibraryDocumentCategory,
} from '@workspace/api-client-react';
import { trustedStorageUploadUrl } from './storage-upload-policy';

export const LIBRARY_MAX_BYTES = 10 * 1024 * 1024;
export const LIBRARY_NAME_MAX_BYTES = 180;

export type UploadStage =
  'queued' | 'requesting' | 'uploading' | 'finalizing' | 'done' | 'failed';

/** Which step failed, so retry resumes at the right point. */
export type FailedAt = 'request' | 'put' | 'complete' | 'invalid';

export type QueueItem = {
  key: string;
  file: File;
  category: LibraryDocumentCategory;
  stage: UploadStage;
  failedAt?: FailedAt;
  error?: string;
  /** Reservation kept so retries never reserve another upload. */
  reservation?: AttachmentUpload;
};

export type UploadDeps = {
  request: (data: LibraryUploadInput) => Promise<AttachmentUpload>;
  put: (url: string, file: File, contentType: string) => Promise<void>;
  complete: (id: string) => Promise<Attachment>;
};

export function contentTypeOf(file: File) {
  return file.type || 'application/octet-stream';
}

export function validateFile(file: File): string | null {
  if (file.size <= 0) return 'This file is empty.';
  if (file.size > LIBRARY_MAX_BYTES)
    return `Larger than the 10 MiB limit (${formatBytes(file.size)}).`;
  if (new TextEncoder().encode(file.name).length > LIBRARY_NAME_MAX_BYTES)
    return 'File name is too long. Rename it to under 180 bytes and try again.';
  return null;
}

export async function putToStorage(
  url: string,
  file: File,
  contentType: string,
) {
  const target = trustedStorageUploadUrl(url);
  if (!target) throw new Error('The upload destination is not trusted.');
  let res: Response;
  try {
    res = await fetch(target, {
      method: 'PUT',
      body: file,
      headers: { 'Content-Type': contentType },
      credentials: 'omit',
      redirect: 'error',
    });
  } catch {
    throw new Error('Network error while sending the file to storage.');
  }
  if (!res.ok)
    throw new Error(`Storage rejected the file (HTTP ${res.status}).`);
}

/**
 * Runs or resumes one upload. Order: request -> PUT -> complete.
 * On retry, an existing reservation is reused; a finalize failure only
 * re-runs finalize. Calls onUpdate with each new state; returns final state.
 */
export async function runUpload(
  item: QueueItem,
  deps: UploadDeps,
  errorText: (e: unknown) => string,
  onUpdate: (next: QueueItem) => void,
): Promise<QueueItem> {
  let cur: QueueItem = { ...item, error: undefined, failedAt: undefined };
  const set = (patch: Partial<QueueItem>) => {
    cur = { ...cur, ...patch };
    onUpdate(cur);
  };
  const invalid = validateFile(cur.file);
  if (invalid) {
    set({ stage: 'failed', failedAt: 'invalid', error: invalid });
    return cur;
  }
  const resumeFinalize = item.failedAt === 'complete' && !!item.reservation;
  if (!resumeFinalize) {
    if (!cur.reservation) {
      set({ stage: 'requesting' });
      try {
        const reservation = await deps.request({
          name: cur.file.name,
          size: cur.file.size,
          contentType: contentTypeOf(cur.file),
          category: cur.category,
        });
        set({ reservation });
      } catch (e) {
        set({ stage: 'failed', failedAt: 'request', error: errorText(e) });
        return cur;
      }
    }
    set({ stage: 'uploading' });
    try {
      await deps.put(
        cur.reservation!.uploadUrl,
        cur.file,
        contentTypeOf(cur.file),
      );
    } catch (e) {
      set({
        stage: 'failed',
        failedAt: 'put',
        error: e instanceof Error ? e.message : 'Upload failed.',
      });
      return cur;
    }
  }
  set({ stage: 'finalizing' });
  try {
    await deps.complete(cur.reservation!.attachment.id);
  } catch (e) {
    set({ stage: 'failed', failedAt: 'complete', error: errorText(e) });
    return cur;
  }
  set({ stage: 'done' });
  return cur;
}

export function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
