import assert from 'node:assert/strict';
import { statSync } from 'node:fs';
import { join } from 'node:path';

export const protectedPages = [
  'dashboard',
  'emails',
  'activity',
  'settings',
  'gmail',
  'contacts',
  'contact-detail',
  'companies',
  'company-detail',
  'system',
  'availability',
  'public-calendar-booking',
  'leads',
  'opportunities',
  'sequences',
  'sequences-individual',
  'sequence-group-detail',
  'sequence-detail',
  'library',
  'anthropic-sdr',
].map((page) => `src/pages/${page}.tsx`);

const deferredComposer = 'src/components/compose-dialog.tsx';
export const pageChunkBudgets = [
  {
    source: 'index.html',
    label: 'Initial app JavaScript graph',
    maxBytes: 600 * 1024,
    includeImports: true,
  },
  {
    source: 'src/pages/emails.tsx',
    label: 'Emails route chunk',
    maxBytes: 120 * 1024,
  },
  {
    source: 'src/pages/emails.tsx',
    label: 'Emails first-load JavaScript graph',
    maxBytes: 700 * 1024,
    includeImports: true,
  },
  {
    source: deferredComposer,
    label: 'Email composer',
    maxBytes: 520 * 1024,
  },
];

function entryFor(manifest, sourcePath) {
  const routeName = sourcePath
    .split('/')
    .at(-1)
    .replace(/\.tsx?$/, '');
  if (manifest[sourcePath]) return sourcePath;
  const entries = Object.entries(manifest);
  return (
    entries.find(([, chunk]) => chunk.src === sourcePath)?.[0] ??
    entries.find(
      ([, chunk]) => chunk.name === routeName && chunk.isDynamicEntry,
    )?.[0]
  );
}

export function checkRouteChunks(manifest) {
  const entry = manifest['index.html'];
  assert.ok(entry?.isEntry, 'The frontend entry must be present.');
  const eager = new Set();
  const visit = (key) => {
    if (eager.has(key)) return;
    eager.add(key);
    assert.ok(manifest[key], `Missing static chunk: ${key}`);
    for (const dependency of manifest[key].imports ?? []) visit(dependency);
  };
  visit('index.html');
  const files = new Set();
  for (const page of protectedPages) {
    const key = entryFor(manifest, page);
    const chunk = key && manifest[key];
    assert.ok(chunk?.isDynamicEntry, `${page} must remain a lazy entry.`);
    assert.ok(!eager.has(key), `${page} must not be eagerly imported.`);
    assert.ok(
      chunk.file && chunk.file !== entry.file,
      `${page} needs its own output chunk.`,
    );
    assert.ok(
      !files.has(chunk.file),
      `${page} must not share another page's entry chunk.`,
    );
    files.add(chunk.file);
  }

  const composer = manifest[deferredComposer];
  assert.ok(
    composer?.isDynamicEntry,
    'The email composer must remain a deferred bundle entry.',
  );
  const emailDependencies = new Set();
  const visitEmailImports = (key) => {
    if (emailDependencies.has(key)) return;
    emailDependencies.add(key);
    for (const dependency of manifest[key]?.imports ?? [])
      visitEmailImports(dependency);
  };
  const emailsEntry = entryFor(manifest, 'src/pages/emails.tsx');
  assert.ok(emailsEntry, 'The Emails route entry must exist.');
  visitEmailImports(emailsEntry);
  assert.ok(
    !emailDependencies.has(deferredComposer),
    'The Emails route must not download the composer before it is opened.',
  );
}

export function checkPageChunkBudgets(manifest, publicRoot) {
  return pageChunkBudgets.map(({ source, label, maxBytes, includeImports }) => {
    const key = entryFor(manifest, source);
    assert.ok(key, `Missing bundle entry for ${label}.`);
    const chunks = new Set();
    const visit = (chunkKey) => {
      if (chunks.has(chunkKey)) return;
      assert.ok(manifest[chunkKey], `Missing static chunk: ${chunkKey}`);
      chunks.add(chunkKey);
      if (includeImports)
        for (const dependency of manifest[chunkKey].imports ?? [])
          visit(dependency);
    };
    visit(key);
    const files = new Set(
      [...chunks].map((chunkKey) => manifest[chunkKey].file),
    );
    const bytes = [...files].reduce(
      (total, file) => total + statSync(join(publicRoot, file)).size,
      0,
    );
    assert.ok(
      bytes <= maxBytes,
      `${label} is ${bytes} bytes; its budget is ${maxBytes}.`,
    );
    return { label, bytes, maxBytes };
  });
}
