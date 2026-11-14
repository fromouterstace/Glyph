import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import {
  checkPageChunkBudgets,
  checkRouteChunks,
} from './lib/route-chunks.mjs';

const path = process.argv[2];
if (!path) throw new Error('Pass the built Vite manifest path.');
const manifest = JSON.parse(await readFile(path, 'utf8'));
checkRouteChunks(manifest);
const budgetResults = checkPageChunkBudgets(
  manifest,
  resolve(dirname(path), '..'),
);
console.log(
  `Route chunk gate passed: protected routes are lazy; ${budgetResults.map(({ label, bytes, maxBytes }) => `${label} ${Math.ceil(bytes / 1024)}/${Math.floor(maxBytes / 1024)} KiB`).join(', ')}.`,
);
