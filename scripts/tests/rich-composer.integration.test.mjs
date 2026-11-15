import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import {
  serviceHarness,
  edge,
  defaultProvider,
  json,
} from './helpers/service-harness.mjs';
import { backfillMessageAttachmentAssociations } from '../../artifacts/api-server/src/lib/attachments.ts';

const store = vi.hoisted(() => ({ files: new Map(), next: 0 }));
vi.mock('../../artifacts/api-server/src/lib/objectStorage', () => ({
  ObjectStorageService: class {
    async getObjectEntityUploadURL() {
      const path = `/objects/uploads/${++store.next}`;
      store.files.set(path, { bytes: Buffer.from('abc'), generation: '1' });
      return `https://storage.googleapis.com/fixture${path}`;
    }
    normalizeObjectEntityPath(url) {
      return new URL(url).pathname.replace('/fixture', '');
    }
    async getObjectEntityFile(path) {
      const value = store.files.get(path);
      if (!value)
        throw Object.assign(new Error('Missing fixture file'), {
          name: 'ObjectNotFoundError',
        });
      return {
        name: path,
        getMetadata: async () => [
          { size: String(value.bytes.length), generation: value.generation },
        ],
        delete: async () => {
          await value.onDelete?.();
          if (value.rejectDelete)
            throw new Error('Fixture cleanup unavailable');
          return store.files.delete(path);
        },
        bucket: {
          file: (_name, options) => ({
            download: async ({ start, end }) => {
              if (options.generation !== value.generation)
                throw Object.assign(new Error('Missing generation'), {
                  code: 404,
                });
              return [value.bytes.subarray(start, end + 1)];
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
const draft = (attachmentIds = []) => ({
  recipientEmail: 'recipient@example.invalid',
  recipientName: '',
  subject: 'Rich fixture',
  body: 'Hello offer https://example.org/plain',
  bodyHtml:
    '<p><strong>Hello</strong> <a href="https://example.org/offer">offer</a> https://example.org/plain</p>',
  trackOpens: true,
  trackClicks: true,
  attachmentIds,
});
async function upload(user, ready = true) {
  const response = await h.request('/attachments', {
    user,
    method: 'POST',
    body: { name: 'report.txt', size: 3, contentType: 'text/plain' },
  });
  expect(response.status).toBe(201);
  const pending = await response.json();
  if (ready)
    expect(
      (
        await h.request(`/attachments/${pending.attachment.id}/complete`, {
          user,
          method: 'POST',
        })
      ).status,
    ).toBe(200);
  return pending;
}
test('attachment routes require sign-in, matching origin and mailbox authorization', async () => {
  expect(
    (await h.request('/attachments', { method: 'POST', body: {} })).status,
  ).toBe(401);
  expect((await h.request('/attachments/unknown')).status).toBe(401);
  const user = h.identity();
  expect(
    (
      await h.request('/attachments', {
        user,
        method: 'POST',
        body: {},
        headers: { origin: 'https://attacker.invalid' },
      })
    ).status,
  ).toBe(403);
});
test('files are private, generation-pinned, persisted with rich drafts and never expose storage paths', async () => {
  const user = h.identity();
  const { attachment } = await upload(user);
  const response = await h.request('/messages', {
    user,
    method: 'POST',
    body: {
      ...draft([attachment.id]),
      bodyHtml: `${draft().bodyHtml}<img src=x onerror=bad()><script>bad()</script>`,
    },
  });
  expect(response.status).toBe(201);
  const message = await response.json();
  expect(message.attachments).toEqual([attachment]);
  expect(message.bodyHtml).toContain('<strong>Hello</strong>');
  expect(message.bodyHtml).not.toMatch(/script|img|onerror/);
  expect(JSON.stringify(message)).not.toMatch(
    /objectPath|generation|ownerId|uploadUrl/,
  );
  const reopened = await (
    await h.request(`/messages/${message.id}`, { user })
  ).json();
  expect(reopened.message.bodyHtml).toBe(message.bodyHtml);
  const file = await h.request(`/attachments/${attachment.id}`, { user });
  expect(file.status).toBe(200);
  expect(file.headers.get('content-disposition')).toContain('attachment;');
  expect(file.headers.get('cache-control')).toBe('private, no-store');
  expect(await file.text()).toBe('abc');
});
test('attachment associations dual-write, preserve JSON compatibility, and backfill idempotently', async () => {
  const user = h.identity();
  const first = await upload(user);
  const second = await upload(user);
  const message = await (
    await h.request('/messages', {
      user,
      method: 'POST',
      body: draft([first.attachment.id]),
    })
  ).json();

  let { rows } = await h.sql(
    `SELECT attachment_id, position, retired_at
     FROM glyph_message_attachments WHERE owner_id=$1 AND message_id=$2`,
    [user, message.id],
  );
  expect(rows).toEqual([
    { attachment_id: first.attachment.id, position: 0, retired_at: null },
  ]);
  expect(message.attachments).toEqual([first.attachment]);

  const reordered = await h.request(`/messages/${message.id}`, {
    user,
    method: 'PATCH',
    body: draft([second.attachment.id, first.attachment.id]),
  });
  expect(reordered.status).toBe(200);
  expect((await reordered.json()).attachments).toEqual([
    second.attachment,
    first.attachment,
  ]);
  ({ rows } = await h.sql(
    `SELECT attachment_id, position, retired_at
     FROM glyph_message_attachments WHERE owner_id=$1 AND message_id=$2
     ORDER BY position`,
    [user, message.id],
  ));
  expect(rows).toEqual([
    { attachment_id: second.attachment.id, position: 0, retired_at: null },
    { attachment_id: first.attachment.id, position: 1, retired_at: null },
  ]);

  await h.sql(
    `UPDATE glyph_message_attachments SET retired_at=now()
     WHERE owner_id=$1 AND message_id=$2`,
    [user, message.id],
  );
  expect(await backfillMessageAttachmentAssociations(user, message.id)).toBe(2);
  expect(await backfillMessageAttachmentAssociations(user, message.id)).toBe(2);
  ({ rows } = await h.sql(
    `SELECT attachment_id, position, retired_at
     FROM glyph_message_attachments WHERE owner_id=$1 AND message_id=$2
     ORDER BY position`,
    [user, message.id],
  ));
  expect(rows).toEqual([
    { attachment_id: second.attachment.id, position: 0, retired_at: null },
    { attachment_id: first.attachment.id, position: 1, retired_at: null },
  ]);
  expect(
    (
      await h.sql(
        'SELECT attachments FROM glyph_messages WHERE id=$1 AND owner_id=$2',
        [message.id, user],
      )
    ).rows[0].attachments,
  ).toEqual([second.attachment, first.attachment]);

  await h.sql(
    `UPDATE glyph_messages SET attachments=$1::jsonb
     WHERE id=$2 AND owner_id=$3`,
    [
      JSON.stringify([{ ...first.attachment, name: 'mismatch.txt' }]),
      message.id,
      user,
    ],
  );
  await expect(
    backfillMessageAttachmentAssociations(user, message.id),
  ).rejects.toMatchObject({ status: 409 });
});
test('cross-owner read, finalization, deletion and attachment reuse are all rejected', async () => {
  const owner = h.identity(),
    other = h.identity();
  const { attachment } = await upload(owner);
  for (const [method, suffix] of [
    ['GET', ''],
    ['DELETE', ''],
    ['POST', '/complete'],
  ]) {
    const result = await h.request(`/attachments/${attachment.id}${suffix}`, {
      user: other,
      method,
    });
    expect(result.status).toBe(404);
    expect(await result.text()).not.toContain('report.txt');
  }
  expect(
    (
      await h.request('/messages', {
        user: other,
        method: 'POST',
        body: draft([attachment.id]),
      })
    ).status,
  ).toBe(400);
});
test('unknown, duplicate and unfinished attachments cannot enter saved drafts', async () => {
  const owner = h.identity();
  const { attachment } = await upload(owner, false);
  for (const ids of [
    ['00000000-0000-4000-8000-000000000000'],
    [attachment.id],
    [attachment.id, attachment.id],
  ]) {
    expect(
      (
        await h.request('/messages', {
          user: owner,
          method: 'POST',
          body: draft(ids),
        })
      ).status,
    ).toBe(400);
  }
});
test('oversized or mismatched actual uploads are rejected and cleaned up', async () => {
  const owner = h.identity();
  const pending = await upload(owner, false);
  const path = new URL(pending.uploadUrl).pathname.replace('/fixture', '');
  store.files.get(path).bytes = Buffer.from('unexpected larger contents');
  expect(
    (
      await h.request(`/attachments/${pending.attachment.id}/complete`, {
        user: owner,
        method: 'POST',
      })
    ).status,
  ).toBe(400);
  expect(store.files.has(path)).toBe(false);
  const rejected = await h.sql(
    'SELECT retired_at FROM glyph_attachments WHERE id=$1',
    [pending.attachment.id],
  );
  expect(rejected.rows[0].retired_at).not.toBeNull();
  expect(
    (await h.request(`/attachments/${pending.attachment.id}`, { user: owner }))
      .status,
  ).toBe(404);
});

test('invalid upload quarantine commits before storage cleanup and remains closed when cleanup fails', async () => {
  const owner = h.identity();
  const pending = await upload(owner, false);
  const path = new URL(pending.uploadUrl).pathname.replace('/fixture', '');
  const file = store.files.get(path);
  file.bytes = Buffer.from('invalid larger contents');
  file.rejectDelete = true;
  file.onDelete = async () => {
    const state = await h.sql(
      'SELECT retired_at FROM glyph_attachments WHERE id=$1',
      [pending.attachment.id],
    );
    expect(state.rows[0].retired_at).not.toBeNull();
  };
  const complete = await h.request(
    `/attachments/${pending.attachment.id}/complete`,
    { user: owner, method: 'POST' },
  );
  expect(complete.status).toBeGreaterThanOrEqual(500);
  expect(store.files.has(path)).toBe(true);
  expect(
    (await h.request(`/attachments/${pending.attachment.id}`, { user: owner }))
      .status,
  ).toBe(404);
  expect(
    (
      await h.request('/messages', {
        user: owner,
        method: 'POST',
        body: draft([pending.attachment.id]),
      })
    ).status,
  ).toBe(400);
});
test('referenced files cannot be retired; removed attachment records and bytes are retained', async () => {
  const user = h.identity();
  const { attachment, uploadUrl } = await upload(user);
  const message = await (
    await h.request('/messages', {
      user,
      method: 'POST',
      body: draft([attachment.id]),
    })
  ).json();
  expect(
    (
      await h.request(`/attachments/${attachment.id}`, {
        user,
        method: 'DELETE',
      })
    ).status,
  ).toBe(409);
  expect(
    (
      await h.request(`/messages/${message.id}`, {
        user,
        method: 'PATCH',
        body: draft([]),
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await h.request(`/attachments/${attachment.id}`, {
        user,
        method: 'DELETE',
      })
    ).status,
  ).toBe(204);
  expect(
    (
      await h.sql('SELECT retired_at FROM glyph_attachments WHERE id=$1', [
        attachment.id,
      ])
    ).rows[0].retired_at,
  ).not.toBeNull();
  const path = new URL(uploadUrl).pathname.replace('/fixture', '');
  expect(store.files.has(path)).toBe(true);
  expect(
    (await h.request(`/attachments/${attachment.id}`, { user })).status,
  ).toBe(404);
});

test('retired attachment records still count toward the owner retention quota', async () => {
  const user = h.identity();
  await h.sql(
    `INSERT INTO glyph_attachments
      (id, owner_id, name, size, content_type, object_path, retired_at)
      SELECT $1 || i::text, $1, 'retained.txt', 1, 'text/plain',
        '/fixture/retained-' || $1 || i::text, now()
      FROM generate_series(1, 100) i`,
    [user],
  );
  const denied = await h.request('/attachments', {
    user,
    method: 'POST',
    body: { name: 'new.txt', size: 3, contentType: 'text/plain' },
  });
  expect(denied.status).toBe(409);
  expect((await denied.json()).error).toContain('retention limit');
  const other = await h.request('/attachments', {
    user: h.identity(),
    method: 'POST',
    body: { name: 'other.txt', size: 3, contentType: 'text/plain' },
  });
  expect(other.status).toBe(201);
});
test('rich formatting and exact attachment bytes reach the Gmail MIME request, not real Gmail', async () => {
  const user = h.identity();
  const { attachment } = await upload(user);
  const message = await (
    await h.request('/messages', {
      user,
      method: 'POST',
      body: draft([attachment.id]),
    })
  ).json();
  let mime;
  edge.proxy.mockImplementation((integration, path, options) => {
    if (path.endsWith('/messages/send')) {
      mime = Buffer.from(JSON.parse(options.body).raw, 'base64url').toString();
      return json({ id: 'synthetic-gmail-send' });
    }
    return defaultProvider(integration, path);
  });
  const sent = await h.request(`/messages/${message.id}/send`, {
    user,
    method: 'POST',
  });
  expect(sent.status).toBe(200);
  expect(mime).toContain('multipart/mixed');
  expect(mime).toContain("filename*=UTF-8''report.txt");
  expect(mime).toContain(Buffer.from('abc').toString('base64'));
  const encodedHtml = mime.match(
    /Content-Type: text\/html[^]*?base64\r\n\r\n([^]*?)\r\n--/,
  )[1];
  const html = Buffer.from(
    encodedHtml.replaceAll('\r\n', ''),
    'base64',
  ).toString();
  expect(html).toContain('<strong>Hello</strong>');
  expect(html).toContain('/api/glyph/l/');
  expect(html.match(/<a href=/g)).toHaveLength(2);
  expect(html.match(/<img /g)).toHaveLength(1);
});
test('only reconstructed attachment bytes reach the MIME payload', async () => {
  const user = h.identity();
  edge.fileScan.mockResolvedValueOnce(Buffer.from('reconstructed attachment'));
  const { attachment } = await upload(user);
  const message = await (
    await h.request('/messages', {
      user,
      method: 'POST',
      body: draft([attachment.id]),
    })
  ).json();
  let mime = '';
  edge.proxy.mockImplementation((integration, path, options) => {
    if (path.endsWith('/messages/send')) {
      mime = Buffer.from(JSON.parse(options.body).raw, 'base64url').toString();
      return json({ id: 'synthetic-sanitized-send' });
    }
    return defaultProvider(integration, path);
  });
  expect(
    (await h.request(`/messages/${message.id}/send`, { user, method: 'POST' }))
      .status,
  ).toBe(200);
  expect(mime).toContain(
    Buffer.from('reconstructed attachment').toString('base64'),
  );
  expect(mime).not.toContain('\r\nYWJj\r\n');
});

test('a security failure leaves the draft unsent and makes no Gmail send request', async () => {
  const user = h.identity();
  const { attachment } = await upload(user);
  const message = await (
    await h.request('/messages', {
      user,
      method: 'POST',
      body: draft([attachment.id]),
    })
  ).json();
  edge.fileScannerConfigured.mockImplementation(() => {
    throw Object.assign(new Error('File scanning is unavailable.'), {
      status: 503,
    });
  });
  const sendsBefore = edge.proxy.mock.calls.filter(([, path]) =>
    path.endsWith('/messages/send'),
  ).length;
  try {
    expect(
      (
        await h.request(`/messages/${message.id}/send`, {
          user,
          method: 'POST',
        })
      ).status,
    ).toBe(503);
  } finally {
    edge.fileScannerConfigured.mockImplementation(() => undefined);
  }
  const { rows } = await h.sql(
    'SELECT status FROM glyph_messages WHERE id=$1',
    [message.id],
  );
  expect(rows[0].status).toBe('draft');
  expect(
    edge.proxy.mock.calls.filter(([, path]) => path.endsWith('/messages/send')),
  ).toHaveLength(sendsBefore);
});

test('reconstruction cannot bypass the total outgoing attachment size limit', async () => {
  const user = h.identity();
  const large = Buffer.alloc(8 * 1024 * 1024, 'x');
  edge.fileScan.mockResolvedValueOnce(large).mockResolvedValueOnce(large);
  const first = await upload(user);
  const second = await upload(user);
  const message = await (
    await h.request('/messages', {
      user,
      method: 'POST',
      body: draft([first.attachment.id, second.attachment.id]),
    })
  ).json();
  const before = edge.proxy.mock.calls.filter(([, path]) =>
    path.endsWith('/messages/send'),
  ).length;
  expect(
    (await h.request(`/messages/${message.id}/send`, { user, method: 'POST' }))
      .status,
  ).toBe(400);
  const { rows } = await h.sql(
    'SELECT status FROM glyph_messages WHERE id=$1',
    [message.id],
  );
  expect(rows[0].status).toBe('draft');
  expect(
    edge.proxy.mock.calls.filter(([, path]) => path.endsWith('/messages/send')),
  ).toHaveLength(before);
});

test('an overwritten finalized file never sends substituted bytes or claims a send', async () => {
  const user = h.identity();
  const pending = await upload(user);
  const message = await (
    await h.request('/messages', {
      user,
      method: 'POST',
      body: draft([pending.attachment.id]),
    })
  ).json();
  const path = new URL(pending.uploadUrl).pathname.replace('/fixture', '');
  store.files.get(path).generation = '2';
  store.files.get(path).bytes = Buffer.from('xyz');
  const before = edge.proxy.mock.calls.filter(([, url]) =>
    url.endsWith('/messages/send'),
  ).length;
  const response = await h.request(`/messages/${message.id}/send`, {
    user,
    method: 'POST',
  });
  expect(response.status).toBe(503);
  expect((await response.json()).error).toContain(
    'attachment could not be loaded',
  );
  const { rows } = await h.sql(
    'SELECT status FROM glyph_messages WHERE id=$1',
    [message.id],
  );
  expect(rows[0].status).toBe('draft');
  expect(
    edge.proxy.mock.calls.filter(([, url]) => url.endsWith('/messages/send')),
  ).toHaveLength(before);
});
test('Unicode plain text and formatted HTML can exceed 100 KiB within their character limits', async () => {
  const user = h.identity();
  const body = '界'.repeat(18000);
  const input = { ...draft(), body, bodyHtml: `<p>${body}</p>` };
  expect(Buffer.byteLength(JSON.stringify(input))).toBeGreaterThan(100 * 1024);
  const response = await h.request('/messages', {
    user,
    method: 'POST',
    body: input,
  });
  expect(response.status).toBe(201);
  expect((await response.json()).bodyHtml).toBe(input.bodyHtml);
});

test('retrying a confirmed web send returns the persisted message without another provider submission', async () => {
  const user = h.identity();
  const message = await (
    await h.request('/messages', {
      user,
      method: 'POST',
      body: draft(),
    })
  ).json();
  const submissions = [];
  edge.proxy.mockImplementation((integration, path, options) => {
    if (path.endsWith('/messages/send')) {
      submissions.push(JSON.parse(options.body).raw);
      return json({ id: 'synthetic-idempotent-send' });
    }
    return defaultProvider(integration, path);
  });
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await h.request(`/messages/${message.id}/send`, {
      user,
      method: 'POST',
    });
    expect(response.status).toBe(200);
    expect((await response.json()).status).toBe('sent');
  }
  expect(submissions).toHaveLength(1);
  const reopened = await (
    await h.request(`/messages/${message.id}`, { user })
  ).json();
  expect(reopened.message.status).toBe('sent');
  expect(reopened.message.bodyHtml).toContain('<strong>Hello</strong>');
  const { rows } = await h.sql(
    "SELECT count(*)::int AS count FROM glyph_events WHERE message_id=$1 AND type='sent'",
    [message.id],
  );
  expect(rows[0].count).toBe(1);
});
