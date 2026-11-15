import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { serviceHarness, edge } from './helpers/service-harness.mjs';
import { ComposerError } from '../../artifacts/api-server/src/lib/composer-policy';

const store = vi.hoisted(() => ({ files: new Map(), next: 0 }));
vi.mock('../../artifacts/api-server/src/lib/objectStorage', () => ({
  ObjectStorageService: class {
    async getObjectEntityUploadURL() {
      const path = `/objects/library-fixture/${++store.next}`;
      store.files.set(path, { bytes: Buffer.from('abc'), generation: '1' });
      return `https://storage.googleapis.com/fixture${path}`;
    }
    normalizeObjectEntityPath(url) {
      return new URL(url).pathname.replace('/fixture', '');
    }
    async getObjectEntityFile(path) {
      const value = store.files.get(path);
      if (!value) throw new Error('Fixture file missing');
      return {
        name: path,
        getMetadata: async () => [
          { size: String(value.bytes.length), generation: value.generation },
        ],
        delete: async () => store.files.delete(path),
        bucket: {
          file: (_name, options) => ({
            download: async () => {
              if (options.generation !== value.generation)
                throw new Error('Generation unavailable');
              return [value.bytes];
            },
          }),
        },
      };
    }
  },
}));
let h;
beforeAll(async () => {
  h = await serviceHarness();
});
afterAll(async () => {
  await h?.close();
});
const input = {
  name: 'sales-guide.txt',
  size: 3,
  contentType: 'text/plain',
  category: 'sales',
};
async function reserve(user, overrides = {}) {
  return h.request('/library', {
    user,
    method: 'POST',
    body: { ...input, ...overrides },
  });
}
async function completed(user, category = 'sales') {
  const response = await reserve(user, { category });
  expect(response.status).toBe(201);
  const pending = await response.json();
  const result = await h.request(`/library/${pending.attachment.id}/complete`, {
    user,
    method: 'POST',
  });
  expect(result.status).toBe(200);
  return pending;
}

test('unsafe extensions and inconsistent MIME types cannot reserve an upload', async () => {
  const user = h.identity();
  for (const name of [
    'code.exe',
    'invoice.exe.pdf',
    'macro.docm',
    'macro.xlsm',
    'legacy.doc',
    'archive.zip',
  ])
    expect((await reserve(user, { name })).status).toBe(400);
  expect(
    (await reserve(user, { name: 'guide.pdf', contentType: 'text/plain' }))
      .status,
  ).toBe(400);
  const rows = await h.sql(
    'SELECT id FROM glyph_attachments WHERE owner_id = $1',
    [user],
  );
  expect(rows.rows).toHaveLength(0);
});

test('missing scanner configuration cannot create reservations or release existing files', async () => {
  const user = h.identity();
  const existing = await completed(user);
  edge.fileScannerConfigured.mockImplementation(() => {
    throw new ComposerError(503, 'File scanning is not configured.');
  });
  try {
    expect((await reserve(user)).status).toBe(503);
    expect(
      (await h.request(`/library/${existing.attachment.id}/content`, { user }))
        .status,
    ).toBe(503);
  } finally {
    edge.fileScannerConfigured.mockImplementation(() => undefined);
  }
});

test('rejected content stays private and retained, without a finalized generation', async () => {
  const user = h.identity();
  const reservation = await (await reserve(user)).json();
  edge.fileScan.mockRejectedValueOnce(
    new ComposerError(400, 'Malware detected.'),
  );
  const response = await h.request(
    `/library/${reservation.attachment.id}/complete`,
    { user, method: 'POST' },
  );
  expect(response.status).toBe(400);
  expect(await (await h.request('/library', { user })).json()).toEqual([]);
  const stored = await h.sql(
    'SELECT generation, retired_at FROM glyph_attachments WHERE id = $1',
    [reservation.attachment.id],
  );
  expect(stored.rows[0].generation).toBeNull();
  expect(stored.rows[0].retired_at).not.toBeNull();
  expect(
    store.files.has(
      new URL(reservation.uploadUrl).pathname.replace('/fixture', ''),
    ),
  ).toBe(true);
});

test('a scanner outage leaves the original pending and permits an explicit completion retry', async () => {
  const user = h.identity();
  const reservation = await (await reserve(user)).json();
  edge.fileScan.mockRejectedValueOnce(
    new ComposerError(503, 'Scanner timeout.'),
  );
  const completePath = `/library/${reservation.attachment.id}/complete`;
  expect((await h.request(completePath, { user, method: 'POST' })).status).toBe(
    503,
  );
  expect(
    (await h.request(`/library/${reservation.attachment.id}/content`, { user }))
      .status,
  ).toBe(409);
  const pending = await h.sql(
    'SELECT generation, retired_at FROM glyph_attachments WHERE id = $1',
    [reservation.attachment.id],
  );
  expect(pending.rows[0]).toEqual({ generation: null, retired_at: null });
  expect((await h.request(completePath, { user, method: 'POST' })).status).toBe(
    200,
  );
});

test('downloads return reconstructed bytes, never the retained original', async () => {
  const user = h.identity();
  edge.fileScan.mockResolvedValueOnce(Buffer.from('reconstructed version'));
  const file = await completed(user);
  const response = await h.request(`/library/${file.attachment.id}/content`, {
    user,
  });
  expect(response.status).toBe(200);
  expect(await response.text()).toBe('reconstructed version');
  expect(
    store.files
      .get(new URL(file.uploadUrl).pathname.replace('/fixture', ''))
      .bytes.toString(),
  ).toBe('abc');
});

test('byte-level mismatch blocks a renamed binary before the paid scanner is called', async () => {
  const user = h.identity();
  const file = await (await reserve(user, { size: 5 })).json();
  store.files.get(
    new URL(file.uploadUrl).pathname.replace('/fixture', ''),
  ).bytes = Buffer.from([77, 90, 0, 0, 0]);
  const calls = edge.fileScan.mock.calls.length;
  expect(
    (
      await h.request(`/library/${file.attachment.id}/complete`, {
        user,
        method: 'POST',
      })
    ).status,
  ).toBe(400);
  expect(edge.fileScan.mock.calls.length).toBe(calls);
});

test('library independently requires a session and same-origin writes but no Gmail connection', async () => {
  expect((await h.request('/library')).status).toBe(401);
  expect((await reserve(null)).status).toBe(401);
  const user = h.identity();
  expect((await h.request('/library', { user, session: null })).status).toBe(
    401,
  );
  expect(
    (
      await h.request('/library', {
        user,
        method: 'POST',
        body: input,
        headers: { origin: 'https://attacker.invalid' },
      })
    ).status,
  ).toBe(403);
  edge.connections.mockResolvedValue([]);
  edge.proxy.mockClear();
  await completed(user);
  expect(edge.proxy).not.toHaveBeenCalled();
  expect((await h.request('/library', { user })).status).toBe(200);
});

test('only finalized owner library files are listed; mail attachments and other accounts stay separate', async () => {
  const user = h.identity();
  const other = h.identity();
  const pending = await reserve(user);
  expect(pending.status).toBe(201);
  const first = await completed(user, 'foundational');
  const second = await completed(user);
  await completed(other);
  await h.sql(
    `INSERT INTO glyph_attachments
    (id,owner_id,name,size,content_type,object_path,generation)
    VALUES ($1,$2,'mail-only.txt',3,'text/plain','/fixture/mail','1')`,
    [h.identity(), user],
  );
  const response = await h.request('/library', { user });
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  const files = await response.json();
  expect(files.map((f) => f.id).sort()).toEqual(
    [first.attachment.id, second.attachment.id].sort(),
  );
  expect(files.map((f) => f.category).sort()).toEqual([
    'foundational',
    'sales',
  ]);
  expect(JSON.stringify(files)).not.toMatch(
    /ownerId|objectPath|generation|storage.googleapis/,
  );
});

test('completion and downloads do not accept another owner or an ordinary mail attachment', async () => {
  const user = h.identity();
  const other = h.identity();
  const file = await completed(user);
  for (const [suffix, method] of [
    ['complete', 'POST'],
    ['content', 'GET'],
  ]) {
    expect(
      (
        await h.request(`/library/${file.attachment.id}/${suffix}`, {
          user: other,
          method,
        })
      ).status,
    ).toBe(404);
  }
  const id = crypto.randomUUID();
  await h.sql(
    `INSERT INTO glyph_attachments
    (id,owner_id,name,size,content_type,object_path,generation)
    VALUES ($1,$2,'mail-only.txt',3,'text/plain','/fixture/mail','1')`,
    [id, user],
  );
  expect((await h.request(`/library/${id}/content`, { user })).status).toBe(
    404,
  );
  const download = await h.request(`/library/${file.attachment.id}/content`, {
    user,
  });
  expect(download.status).toBe(200);
  expect(await download.text()).toBe('abc');
  expect(download.headers.get('content-type')).toMatch(
    /application\/octet-stream/,
  );
  expect(download.headers.get('content-disposition')).toMatch(/^attachment;/);
  expect(download.headers.get('x-content-type-options')).toBe('nosniff');
});

test('invalid categories, unsafe filenames, and excessive sizes cannot reserve files', async () => {
  const user = h.identity();
  for (const overrides of [
    { category: 'unknown' },
    { name: '../report.pdf' },
    { name: 'a\nb' },
    { size: 0 },
    { size: 10485761 },
    { size: 2.5 },
  ])
    expect((await reserve(user, overrides)).status).toBe(400);
  expect(await (await h.request('/library', { user })).json()).toEqual([]);
});

test('failed size verification quarantines the upload; valid finalization retries are idempotent', async () => {
  const user = h.identity();
  const result = await reserve(user, { size: 4 });
  const pending = await result.json();
  expect(
    (
      await h.request(`/library/${pending.attachment.id}/complete`, {
        user,
        method: 'POST',
      })
    ).status,
  ).toBe(400);
  expect(await (await h.request('/library', { user })).json()).toEqual([]);
  const valid = await completed(user);
  expect(
    (
      await h.request(`/library/${valid.attachment.id}/complete`, {
        user,
        method: 'POST',
      })
    ).status,
  ).toBe(200);
  expect((await (await h.request('/library', { user })).json()).length).toBe(1);
  store.files.get(
    new URL(valid.uploadUrl).pathname.replace('/fixture', ''),
  ).generation = '2';
  expect(
    (await h.request(`/library/${valid.attachment.id}/content`, { user }))
      .status,
  ).toBe(503);
});
