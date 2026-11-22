import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

// Exercise the installed SDK, not the service harness's connector mock.
const apiRequire = createRequire(
  new URL('../../artifacts/api-server/package.json', import.meta.url),
);
const { ReplitConnectors } = apiRequire('@replit/connectors-sdk');
const identity = apiRequire(
  join(dirname(apiRequire.resolve('@replit/connectors-sdk')), 'identity.js'),
);
let transport;

beforeEach(() => {
  vi.spyOn(identity, 'buildHeaders').mockResolvedValue({
    'X-Replit-Token': 'fixture-identity-not-a-real-credential',
  });
  transport = new ReplitConnectors({
    baseUrl: 'https://connectors.example.invalid',
  }).createProxyFetch('google-mail');
});

afterEach(() => vi.restoreAllMocks());

test.each(['headers', 'body'])(
  'the installed connector fetch adapter aborts a stalled response %s',
  async (phase) => {
    const controller = new AbortController();
    const started = Promise.withResolvers();
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation((url, init) => {
        started.resolve(init?.signal);
        expect(url).toBe(
          'https://connectors.example.invalid/api/v2/proxy/gmail/v1/users/me/messages',
        );
        expect(init.headers['Connector-Name']).toBe('google-mail');
        if (!init.signal) throw new Error('SDK dropped cancellation');
        if (phase === 'headers')
          return new Promise((_resolve, reject) => {
            init.signal.addEventListener(
              'abort',
              () => reject(init.signal.reason),
              { once: true },
            );
          });
        return Promise.resolve(
          new Response(
            new ReadableStream({
              start(stream) {
                init.signal.addEventListener(
                  'abort',
                  () => stream.error(init.signal.reason),
                  { once: true },
                );
              },
            }),
          ),
        );
      });
    const reading = transport('/gmail/v1/users/me/messages', {
      method: 'GET',
      signal: controller.signal,
    }).then((response) => response.json());
    const rejected = expect(reading).rejects.toThrow('Read timed out');
    expect(await started.promise).toBe(controller.signal);
    controller.abort(new DOMException('Read timed out', 'TimeoutError'));
    await rejected;
    expect(fetch).toHaveBeenCalledTimes(1);
  },
);

test('connector identity refresh keeps the read cancellation signal', async () => {
  const controller = new AbortController();
  const secondRead = Promise.withResolvers();
  const fetch = vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(new Response(null, { status: 401 }))
    .mockImplementationOnce((_url, init) => {
      secondRead.resolve(init?.signal);
      if (!init.signal) throw new Error('SDK dropped cancellation');
      return new Promise((_resolve, reject) => {
        init.signal.addEventListener(
          'abort',
          () => reject(init.signal.reason),
          { once: true },
        );
      });
    });
  const rejected = expect(
    transport('/gmail/v1/users/me/messages', {
      method: 'GET',
      signal: controller.signal,
    }),
  ).rejects.toThrow('Read timed out');
  expect(await secondRead.promise).toBe(controller.signal);
  controller.abort(new DOMException('Read timed out', 'TimeoutError'));
  await rejected;
  expect(fetch).toHaveBeenCalledTimes(2);
});
