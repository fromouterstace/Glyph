import test from 'node:test';
import assert from 'node:assert/strict';
import { checkRouteChunks, protectedPages } from './lib/route-chunks.mjs';

function manifest() {
  const result = Object.fromEntries([
    ['index.html', { isEntry: true, file: 'entry.js', imports: ['_react.js'] }],
    ['_react.js', { file: 'react.js' }],
    ...protectedPages.map((page) => [
      page,
      { isDynamicEntry: true, file: `${page}.js` },
    ]),
    [
      'src/components/compose-dialog.tsx',
      { isDynamicEntry: true, file: 'compose-dialog.js' },
    ],
  ]);
  result['src/pages/emails.tsx'].imports = ['_react.js'];
  result['src/pages/emails.tsx'].dynamicImports = [
    'src/components/compose-dialog.tsx',
  ];
  return result;
}

test('accepts separately loaded routes and shared dependencies', () => {
  assert.doesNotThrow(() => checkRouteChunks(manifest()));
});
test('a shared library name cannot shadow an exact page source entry', () => {
  const value = {
    '_sequences-shared.js': { name: 'sequences', file: 'sequences-shared.js' },
    ...manifest(),
  };
  assert.doesNotThrow(() => checkRouteChunks(value));
});
test('a shared library cannot impersonate a missing route entry', () => {
  const value = manifest();
  delete value['src/pages/sequences.tsx'];
  value['_sequences-shared.js'] = {
    name: 'sequences',
    file: 'sequences-shared.js',
  };
  assert.throws(() => checkRouteChunks(value), /must remain a lazy entry/);
});

test('rejects a missing frontend entry', () => {
  const value = manifest();
  delete value['index.html'];
  assert.throws(() => checkRouteChunks(value), /entry must be present/);
});

for (const page of protectedPages) {
  test(`rejects missing lazy route ${page}`, () => {
    const value = manifest();
    delete value[page];
    assert.throws(() => checkRouteChunks(value), /must remain a lazy entry/);
  });
}

test('rejects a route eagerly imported through a shared dependency', () => {
  const value = manifest();
  value['_react.js'].imports = [protectedPages[0]];
  assert.throws(() => checkRouteChunks(value), /must not be eagerly imported/);
});

test('rejects routes collapsed into the initial bundle or each other', () => {
  const value = manifest();
  value[protectedPages[0]].file = 'entry.js';
  assert.throws(() => checkRouteChunks(value), /needs its own output chunk/);
  value[protectedPages[0]].file = value[protectedPages[1]].file;
  assert.throws(() => checkRouteChunks(value), /must not share/);
});

test('rejects a missing static dependency', () => {
  const value = manifest();
  delete value['_react.js'];
  assert.throws(() => checkRouteChunks(value), /Missing static chunk/);
});

test('rejects statically bundling the composer into the Emails route', () => {
  const value = manifest();
  value['src/pages/emails.tsx'].imports.push(
    'src/components/compose-dialog.tsx',
  );
  assert.throws(() => checkRouteChunks(value), /before it is opened/);
});

test('rejects removing the deferred composer entry', () => {
  const value = manifest();
  delete value['src/components/compose-dialog.tsx'];
  assert.throws(() => checkRouteChunks(value), /deferred bundle entry/);
});
