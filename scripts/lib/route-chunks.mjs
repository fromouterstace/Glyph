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
].map((page) => `src/pages/${page}.tsx`);

const deferredComposer = 'src/components/compose-dialog.tsx';
export const pageChunkBudgets = [
  {
    source: 'src/pages/emails.tsx',
    label: 'Emails page',
    maxBytes: 120 * 1024,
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
  return Object.entries(manifest).find(
    ([key, chunk]) =>
      key === sourcePath ||
      chunk.src === sourcePath ||
      chunk.name === routeName,
  )?.[0];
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
  return pageChunkBudgets.map(({ source, label, maxBytes }) => {
    const key = entryFor(manifest, source);
    assert.ok(key, `Missing bundle entry for ${label}.`);
    const bytes = statSync(join(publicRoot, manifest[key].file)).size;
    assert.ok(
      bytes <= maxBytes,
      `${label} is ${bytes} bytes; its budget is ${maxBytes}.`,
    );
    return { label, bytes, maxBytes };
  });
}
