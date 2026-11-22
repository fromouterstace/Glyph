import { expect, it } from 'vitest';
import { readFileText } from '../src/lib/lead-import';

const blob = (bytes: number[]) =>
  new File([new Uint8Array(bytes)], 'leads.csv', { type: 'text/csv' });

it('decodes valid UTF-8 including multibyte characters', async () => {
  // "email\nzoë@x.test\n" with ë as 0xC3 0xAB
  const bytes = [
    ...[...'email\nzo'].map((c) => c.charCodeAt(0)),
    0xc3,
    0xab,
    ...[...'@x.test\n'].map((c) => c.charCodeAt(0)),
  ];
  await expect(readFileText(blob(bytes))).resolves.toBe('email\nzoë@x.test\n');
});

it('rejects invalid UTF-8 instead of substituting characters', async () => {
  // 0xE9 alone is Latin-1 "é", invalid as UTF-8.
  const bytes = [0x65, 0x6d, 0x61, 0x69, 0x6c, 0x0a, 0xe9, 0x0a];
  await expect(readFileText(blob(bytes))).rejects.toThrow();
});

it('falls back to FileReader when arrayBuffer is unavailable', async () => {
  const f = blob([0x6f, 0x6b]);
  Object.defineProperty(f, 'arrayBuffer', { value: undefined });
  await expect(readFileText(f)).resolves.toBe('ok');
  const bad = blob([0xff]);
  Object.defineProperty(bad, 'arrayBuffer', { value: undefined });
  await expect(readFileText(bad)).rejects.toThrow();
});
