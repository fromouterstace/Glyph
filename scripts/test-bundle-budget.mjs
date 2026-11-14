import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  checkPageChunkBudgets,
  pageChunkBudgets,
} from './lib/route-chunks.mjs';

function fixture(pageSize, composerSize = pageSize) {
  const root = mkdtempSync(join(tmpdir(), 'glyph-chunk-budget-'));
  mkdirSync(join(root, 'assets'));
  const manifest = Object.fromEntries(
    pageChunkBudgets.map(({ source }) => [
      source,
      { file: `assets/${source.split('/').at(-1)}.js` },
    ]),
  );
  for (const [source, entry] of Object.entries(manifest))
    writeFileSync(
      join(root, entry.file),
      Buffer.alloc(source.includes('compose-dialog') ? composerSize : pageSize),
    );
  return { root, manifest };
}

test('page and composer chunks fit their explicit release budgets', () => {
  const { root, manifest } = fixture(1024);
  try {
    assert.equal(checkPageChunkBudgets(manifest, root).length, 2);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('oversized composer is rejected rather than silently regressing', () => {
  const { root, manifest } = fixture(1024, 520 * 1024 + 1);
  try {
    assert.throws(
      () => checkPageChunkBudgets(manifest, root),
      /Email composer.*budget/,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('oversized Emails route is rejected before release', () => {
  const { root, manifest } = fixture(120 * 1024 + 1, 1024);
  try {
    assert.throws(
      () => checkPageChunkBudgets(manifest, root),
      /Emails page.*budget/,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
