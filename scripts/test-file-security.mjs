import test from 'node:test';
import assert from 'node:assert/strict';
import { createFileSecurity } from '../artifacts/api-server/src/lib/file-security.ts';

const source = (patch = {}) => ({
  owner: 'owner-a',
  id: 'file-a',
  generation: '1',
  size: 3,
  name: 'guide.txt',
  contentType: 'text/plain',
  load: async () => Buffer.from('abc'),
  ...patch,
});

test('only reconstructed bytes are released; cache is owner/version scoped and verifies retained bytes', async () => {
  let calls = 0;
  let configured = true;
  const secure = createFileSecurity(
    async () => {
      calls++;
      return Buffer.from('sanitized');
    },
    () => {
      if (!configured) throw new Error('not configured');
    },
  );
  assert.equal((await secure(source())).toString(), 'sanitized');
  assert.equal((await secure(source())).toString(), 'sanitized');
  assert.equal(calls, 1);
  await assert.rejects(
    secure(source({ load: async () => Buffer.from('bad') })),
    /contents changed/,
  );
  await assert.rejects(
    secure(
      source({
        load: async () => {
          throw new Error('missing generation');
        },
      }),
    ),
    /missing generation/,
  );
  await secure(source({ owner: 'owner-b' }));
  await secure(source({ generation: '2' }));
  assert.equal(calls, 3);
  configured = false;
  await assert.rejects(secure(source()), /not configured/);
});

test('timeouts and unknown verdicts never create a positive cache entry; retry remains possible', async () => {
  let calls = 0;
  const secure = createFileSecurity(
    async () => {
      if (++calls === 1) throw new Error('scanner timeout');
      return Buffer.from('safe');
    },
    () => undefined,
  );
  await assert.rejects(secure(source()), /timeout/);
  assert.equal((await secure(source())).toString(), 'safe');
  assert.equal(calls, 2);
  await assert.rejects(
    secure(source({ id: 'bad-size', size: 4 })),
    /size changed/,
  );
  await assert.rejects(
    secure(source({ id: 'executable', name: 'bad.exe' })),
    /Executable|Use PDF/,
  );
});

test('concurrent identical work is deduplicated; per-owner and global work are bounded', async () => {
  let release;
  let calls = 0;
  const wait = new Promise((resolve) => {
    release = resolve;
  });
  const secure = createFileSecurity(
    async () => {
      calls++;
      await wait;
      return Buffer.from('safe');
    },
    () => undefined,
  );
  const first = secure(source());
  const duplicate = secure(source());
  await assert.rejects(secure(source({ id: 'different' })), /busy/);
  const secondOwner = secure(source({ owner: 'owner-b' }));
  await assert.rejects(secure(source({ owner: 'owner-c' })), /busy/);
  release();
  assert.deepEqual(
    await Promise.all([first, duplicate, secondOwner]),
    Array(3).fill(Buffer.from('safe')),
  );
  assert.equal(calls, 2);
});

test('positive verdicts expire and memory bounds evict old reconstructed files', async () => {
  let time = 0;
  let calls = 0;
  const secure = createFileSecurity(
    async () => {
      calls++;
      return Buffer.from('safe');
    },
    () => undefined,
    () => time,
    4,
  );
  await secure(source());
  await secure(source({ id: 'second' }));
  await secure(source());
  assert.equal(calls, 3);
  time = 5 * 60_000 + 1;
  await secure(source());
  assert.equal(calls, 4);
  const noCache = createFileSecurity(
    async () => {
      calls++;
      return Buffer.from('larger than limit');
    },
    () => undefined,
    () => time,
    1,
  );
  await noCache(source());
  await noCache(source());
  assert.equal(calls, 6);
});
