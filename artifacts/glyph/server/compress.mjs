import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';

// Compress once at build time so serving costs no CPU per request.
const assets = join(resolve(process.argv[2]), 'assets');
const encoders = [
  [
    'br',
    (body) =>
      promisify(brotliCompress)(body, {
        params: { [constants.BROTLI_PARAM_QUALITY]: 11 },
      }),
  ],
  ['gz', (body) => promisify(gzip)(body, { level: 9 })],
];

for (const name of await readdir(assets)) {
  if (!/\.(?:js|css|svg)$/.test(name)) continue;
  const file = join(assets, name);
  const body = await readFile(file);
  for (const [suffix, encode] of encoders) {
    const compressed = await encode(body);
    if (compressed.length < body.length)
      await writeFile(`${file}.${suffix}`, compressed);
  }
}
