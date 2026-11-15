import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import {
  createCloudmersiveClient,
  FILE_THREAT_FLAGS,
  requireFileScanner,
  sanitizeWithCloudmersive,
} from '../artifacts/api-server/src/lib/cloudmersive-client.ts';

const input = { name: 'private-business-plan.txt', contentType: 'text/plain' };
const original = Buffer.from('abc');
const clean = () => ({
  CleanResult: true,
  FoundViruses: [],
  ...Object.fromEntries(FILE_THREAT_FLAGS.map((flag) => [flag, false])),
});
const json = (data) => new Response(JSON.stringify(data));
function reconstructed(bytes = 'sanitized', overrides = {}) {
  return new Response(bytes, {
    headers: {
      'content-type': 'application/octet-stream',
      'X-CDR-CleanResult': 'true',
      'X-CDR-FoundViruses': '[]',
      ...Object.fromEntries(
        FILE_THREAT_FLAGS.map((flag) => [`X-CDR-${flag}`, 'false']),
      ),
      ...overrides,
    },
  });
}
const status = (expected) => (error) => error.status === expected;
function failedStream(statusCode) {
  return new Response(
    new ReadableStream({
      start(controller) {
        controller.error(new Error('inert fixture stream error'));
      },
    }),
    { status: statusCode },
  );
}

test('antivirus precedes CDR; output is inspected and rescanned; no original fallback or filename disclosure', async () => {
  const requests = [];
  const scan = createCloudmersiveClient('fixture-key', async (url, options) => {
    requests.push({ url, ...options });
    return url.includes('/cdr/') ? reconstructed() : json(clean());
  });
  assert.equal((await scan(input, original)).toString(), 'sanitized');
  assert.equal(requests.length, 3);
  assert.deepEqual(
    requests.map((r) => new URL(r.url).pathname),
    [
      '/virus/scan/file/advanced',
      '/cdr/sanitization/file/advanced',
      '/virus/scan/file/advanced',
    ],
  );
  for (const request of requests) {
    assert.equal(new URL(request.url).origin, 'https://api.cloudmersive.com');
    assert.equal(request.redirect, 'error');
    assert.equal(request.headers.Apikey, 'fixture-key');
    for (const [key, value] of Object.entries(request.headers))
      if (key.startsWith('allow')) assert.equal(value, 'false', key);
    assert.equal(request.headers.restrictFileTypes.includes('.docm'), false);
    const file = request.body.get(
      request.url.includes('/cdr/') ? 'InputFile' : 'inputFile',
    );
    assert.equal(file.name, 'upload.txt');
  }
  assert.equal(await requests[0].body.get('inputFile').text(), 'abc');
  assert.equal(await requests[2].body.get('inputFile').text(), 'sanitized');
});

test('all documented active-content findings and infected results block before reconstruction', async () => {
  assert.equal(FILE_THREAT_FLAGS.length, 12);
  for (const finding of [
    { CleanResult: false },
    { FoundViruses: [{ VirusName: 'inert-test-verdict' }] },
    ...FILE_THREAT_FLAGS.map((flag) => ({ [flag]: true })),
  ]) {
    let calls = 0;
    const scan = createCloudmersiveClient('fixture-key', async () => {
      calls++;
      return json({ ...clean(), ...finding });
    });
    await assert.rejects(scan(input, original), status(400));
    assert.equal(calls, 1);
  }
});

test('missing, malformed and ambiguous scan verdicts fail closed', async () => {
  for (const result of [
    null,
    [],
    {},
    { ...clean(), CleanResult: 'true' },
    { ...clean(), ContainsMacros: undefined },
    { ...clean(), ContainsScript: null },
    { ...clean(), FoundViruses: 'none' },
  ]) {
    const scan = createCloudmersiveClient('fixture-key', async () =>
      json(result),
    );
    await assert.rejects(scan(input, original), status(503));
  }
  const acceptedNull = createCloudmersiveClient('fixture-key', async (url) =>
    url.includes('/cdr/')
      ? reconstructed()
      : json({ ...clean(), FoundViruses: null }),
  );
  assert.equal((await acceptedNull(input, original)).toString(), 'sanitized');
});

test('CDR must supply explicit clean metadata, binary output and a matching reconstructed format', async () => {
  for (const result of [
    () => reconstructed('safe', { 'X-CDR-CleanResult': '' }),
    () => reconstructed('safe', { 'X-CDR-ContainsMacros': '' }),
    () => reconstructed('safe', { 'X-CDR-FoundViruses': 'invalid-json' }),
    () => reconstructed('safe', { 'content-type': 'text/html' }),
    () => reconstructed('<script>blocked</script>'),
    () => reconstructed(''),
    () => new Response(null),
  ]) {
    const scan = createCloudmersiveClient('fixture-key', async (url) =>
      url.includes('/cdr/') ? result() : json(clean()),
    );
    await assert.rejects(scan(input, original), status(503));
  }
  const unsafe = createCloudmersiveClient('fixture-key', async (url) =>
    url.includes('/cdr/')
      ? reconstructed('safe', { 'X-CDR-ContainsMacros': 'true' })
      : json(clean()),
  );
  await assert.rejects(unsafe(input, original), status(400));
});

test('provider errors, redirects, malformed JSON, oversized and failed streams never release bytes', async () => {
  for (const reply of [
    () => new Response('denied', { status: 401 }),
    () => failedStream(401),
    () => new Response('throttled', { status: 429 }),
    () =>
      new Response(null, {
        status: 302,
        headers: { location: 'https://attacker.invalid' },
      }),
    () => new Response('invalid-json'),
    () => new Response('x'.repeat(65537)),
    () => new Response(null),
    () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.error(new Error('broken'));
          },
        }),
      ),
  ]) {
    let calls = 0;
    const scan = createCloudmersiveClient('fixture-key', async () => {
      calls++;
      return reply();
    });
    await assert.rejects(scan(input, original), status(503));
    assert.equal(calls, 1);
  }
  const huge = createCloudmersiveClient('fixture-key', async (url) =>
    url.includes('/cdr/')
      ? reconstructed(Buffer.alloc(10 * 1024 * 1024 + 1))
      : json(clean()),
  );
  await assert.rejects(huge(input, original), status(503));
});

test('missing configuration and deadlines cannot silently disable scanning or leak transport errors', async () => {
  let calls = 0;
  const transport = async (_url, options) => {
    calls++;
    await delay(15);
    options.signal.throwIfAborted();
    throw new Error('must not expose provider details');
  };
  await assert.rejects(
    createCloudmersiveClient(undefined, transport)(input, original),
    status(503),
  );
  await assert.rejects(
    createCloudmersiveClient('fixture', transport)(input, Buffer.alloc(0)),
    status(503),
  );
  await assert.rejects(
    createCloudmersiveClient('fixture', transport)(
      input,
      Buffer.alloc(10 * 1024 * 1024 + 1),
    ),
    status(503),
  );
  assert.equal(calls, 0);
  await assert.rejects(
    createCloudmersiveClient('fixture', transport, 1)(input, original),
    status(503),
  );
  assert.equal(calls, 1);
  await assert.rejects(
    createCloudmersiveClient('fixture', async () => {
      throw new Error('private upstream response');
    })(input, original),
    (error) =>
      error.status === 503 && !error.message.includes('private upstream'),
  );
});

test('runtime scanner requires a server-only key and invokes the same verified pipeline', async (t) => {
  const saved = process.env;
  process.env = { ...saved, CLOUDMERSIVE_API_KEY: '' };
  t.after(() => {
    process.env = saved;
  });
  assert.throws(requireFileScanner, status(503));
  process.env.CLOUDMERSIVE_API_KEY = 'test-fixture-not-a-credential';
  requireFileScanner();
  t.mock.method(globalThis, 'fetch', async (url) =>
    url.includes('/cdr/') ? reconstructed() : json(clean()),
  );
  assert.equal(
    (await sanitizeWithCloudmersive(input, original)).toString(),
    'sanitized',
  );
});
