import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkPageChunkBudgets } from './lib/route-chunks.mjs';

function fixture(pageSize, composerSize = pageSize) {
  const root = mkdtempSync(join(tmpdir(), 'glyph-chunk-budget-'));
  mkdirSync(join(root, 'assets'));
  const manifest = {
    'index.html': { file: 'index.html', imports: ['react.js'] },
    'react.js': { file: 'assets/react.js' },
    'src/pages/emails.tsx': {
      file: 'assets/emails.js',
      imports: ['react.js'],
    },
    'src/components/compose-dialog.tsx': {
      file: 'assets/compose.js',
    },
  };
  writeFileSync(join(root, 'index.html'), '<!doctype html>');
  for (const [source, entry] of Object.entries(manifest))
    if (source !== 'index.html')
      writeFileSync(
        join(root, entry.file),
        Buffer.alloc(
          source.includes('compose-dialog') ? composerSize : pageSize,
        ),
      );
  return { root, manifest };
}

test('page and composer chunks fit their explicit release budgets', () => {
  const { root, manifest } = fixture(1024);
  try {
    assert.equal(checkPageChunkBudgets(manifest, root).length, 4);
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
      /Emails route chunk.*budget/,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('oversized shared dependencies are rejected from the first-load graph', () => {
  const { root, manifest } = fixture(1024);
  try {
    manifest['editor.js'] = { file: 'assets/editor.js' };
    manifest['src/pages/emails.tsx'].imports.push('editor.js');
    writeFileSync(
      join(root, manifest['editor.js'].file),
      Buffer.alloc(700 * 1024),
    );
    assert.throws(
      () => checkPageChunkBudgets(manifest, root),
      /Emails first-load JavaScript graph.*budget/,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('oversized entry dependencies are rejected from the initial app graph', () => {
  const { root, manifest } = fixture(1024);
  try {
    manifest['index.html'].imports.push('shared.js');
    manifest['shared.js'] = { file: 'assets/shared.js' };
    writeFileSync(
      join(root, manifest['shared.js'].file),
      Buffer.alloc(600 * 1024),
    );
    assert.throws(
      () => checkPageChunkBudgets(manifest, root),
      /Initial app JavaScript graph.*budget/,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
