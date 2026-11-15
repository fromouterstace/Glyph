import { inspectUploadContent } from './upload-content-inspection';
import {
  requireFileScanner,
  sanitizeWithCloudmersive,
} from './cloudmersive-client';
import { ComposerError } from './composer-policy';
import type { UploadIdentity } from './upload-file-policy';
import { createHash } from 'node:crypto';

type Source = UploadIdentity & {
  owner: string;
  id: string;
  generation: string;
  size: number;
  load: () => Promise<Buffer>;
};

/** Originals stay private and unchanged. Only verified, reconstructed bytes leave this gate. */
export function createFileSecurity(
  scan = sanitizeWithCloudmersive,
  configured = requireFileScanner,
  now = Date.now,
  cacheLimit = 50 * 1024 * 1024,
) {
  const cache = new Map<
    string,
    { bytes: Buffer; until: number; sourceHash: string }
  >();
  const pending = new Map<string, Promise<Buffer>>();
  const owners = new Set<string>();
  let cachedBytes = 0;
  return async (source: Source): Promise<Buffer> => {
    configured(); // Even a warm cache must not bypass disabled/missing credentials.
    const key = JSON.stringify([
      'file-policy-v1',
      source.owner,
      source.id,
      source.generation,
      source.name,
      source.contentType,
      source.size,
    ]);
    for (const [id, entry] of cache) {
      if (entry.until <= now()) {
        cachedBytes -= entry.bytes.length;
        cache.delete(id);
      }
    }
    const active = pending.get(key);
    if (active) return active;
    if (pending.size >= 2 || owners.has(source.owner))
      throw new ComposerError(
        503,
        'File safety checks are busy. The file remains blocked; retry shortly.',
      );
    owners.add(source.owner);
    const work = (async () => {
      const original = await source.load();
      if (original.length !== source.size)
        throw new ComposerError(
          409,
          'Stored file size changed. Upload the file again.',
        );
      const sourceHash = createHash('sha256').update(original).digest('hex');
      const saved = cache.get(key);
      if (saved) {
        if (saved.sourceHash !== sourceHash)
          throw new ComposerError(
            409,
            'Stored file contents changed. Upload the file again.',
          );
        return saved.bytes;
      }
      const invalid = await inspectUploadContent(source, original);
      if (invalid) throw new ComposerError(400, invalid);
      const bytes = await scan(source, original);
      if (bytes.length <= cacheLimit) {
        while (cachedBytes + bytes.length > cacheLimit && cache.size) {
          const oldest = cache.entries().next().value!;
          cachedBytes -= oldest[1].bytes.length;
          cache.delete(oldest[0]);
        }
        cache.set(key, { bytes, until: now() + 5 * 60_000, sourceHash });
        cachedBytes += bytes.length;
      }
      return bytes;
    })();
    pending.set(key, work);
    try {
      return await work;
    } finally {
      pending.delete(key);
      owners.delete(source.owner);
    }
  };
}

export const secureFileContent = createFileSecurity();
