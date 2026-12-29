import { expect, it, vi } from 'vitest';
import { putToStorage, runUpload, type QueueItem } from '@/lib/library-upload';

const reservation = {
  attachment: {
    id: 'a1',
    name: 'deck.pdf',
    size: 4,
    contentType: 'application/pdf',
  },
  uploadUrl: 'https://storage.googleapis.com/put',
};
const item = (): QueueItem => ({
  key: 'k',
  file: new File(['abcd'], 'deck.pdf', { type: 'application/pdf' }),
  category: 'sales',
  stage: 'queued',
});
const errText = (e: unknown) => (e as Error).message;

it('requests, PUTs, then finalizes in order', async () => {
  const calls: string[] = [];
  const deps = {
    request: vi.fn(async () => (calls.push('request'), reservation)),
    put: vi.fn(async () => void calls.push('put')),
    complete: vi.fn(
      async () => (calls.push('complete'), reservation.attachment),
    ),
  };
  const out = await runUpload(item(), deps, errText, () => {});
  expect(calls).toEqual(['request', 'put', 'complete']);
  expect(deps.request).toHaveBeenCalledWith({
    name: 'deck.pdf',
    size: 4,
    contentType: 'application/pdf',
    category: 'sales',
  });
  expect(out.stage).toBe('done');
});

it('never finalizes when PUT fails, and retry reuses the reservation', async () => {
  const deps = {
    request: vi.fn(async () => reservation),
    put: vi
      .fn()
      .mockRejectedValueOnce(new Error('HTTP 403'))
      .mockResolvedValue(undefined),
    complete: vi.fn(async () => reservation.attachment),
  };
  const failed = await runUpload(item(), deps, errText, () => {});
  expect(failed.stage).toBe('failed');
  expect(failed.failedAt).toBe('put');
  expect(deps.complete).not.toHaveBeenCalled();
  const retried = await runUpload(failed, deps, errText, () => {});
  expect(retried.stage).toBe('done');
  expect(deps.request).toHaveBeenCalledTimes(1);
});

it('finalize retry does not reserve or PUT again', async () => {
  const deps = {
    request: vi.fn(async () => reservation),
    put: vi.fn(async () => {}),
    complete: vi
      .fn()
      .mockRejectedValueOnce(new Error('Not found'))
      .mockResolvedValue(reservation.attachment),
  };
  const failed = await runUpload(item(), deps, errText, () => {});
  expect(failed).toMatchObject({
    stage: 'failed',
    failedAt: 'complete',
    error: 'Not found',
  });
  const retried = await runUpload(failed, deps, errText, () => {});
  expect(retried.stage).toBe('done');
  expect(deps.request).toHaveBeenCalledTimes(1);
  expect(deps.put).toHaveBeenCalledTimes(1);
});

it('rejects oversized files before reserving', async () => {
  const big = {
    ...item(),
    file: new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'big.bin'),
  };
  const deps = { request: vi.fn(), put: vi.fn(), complete: vi.fn() };
  const out = await runUpload(big, deps, errText, () => {});
  expect(out.failedAt).toBe('invalid');
  expect(deps.request).not.toHaveBeenCalled();
});

it('does not send Library bytes to an untrusted upload destination', async () => {
  const fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  try {
    await expect(
      putToStorage(
        'https://attacker.invalid/put',
        new File(['abcd'], 'deck.pdf'),
        'application/pdf',
      ),
    ).rejects.toThrow('The upload destination is not trusted.');
    expect(fetchMock).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});

it('preserves each selected Library cohort through reservation', async () => {
  const categories = [
    'foundational',
    'sales',
    'inbound_copy',
    'outbound_copy',
    'sequitor_copy',
    'other',
  ] as const;
  for (const category of categories) {
    const deps = {
      request: vi.fn(async () => reservation),
      put: vi.fn(async () => {}),
      complete: vi.fn(async () => reservation.attachment),
    };
    const out = await runUpload(
      { ...item(), category },
      deps,
      errText,
      () => {},
    );
    expect(out.stage).toBe('done');
    expect(deps.request).toHaveBeenCalledWith(
      expect.objectContaining({ category }),
    );
  }
});
