import test from 'node:test';
import assert from 'node:assert/strict';
import {
  moduleRequests,
  sourceAuditProjects,
  unreachableSources,
} from './lib/source-structure.mjs';

test('source discovery includes both shipped apps and their actual entrypoints', () => {
  assert.deepEqual(
    sourceAuditProjects.map(({ directory, entry }) => [directory, entry]),
    [
      ['artifacts/glyph/src', 'main.tsx'],
      ['artifacts/api-server/src', 'index.ts'],
    ],
  );
});

test('imports, reexports, side effects and lazy imports are graph edges', () => {
  const source =
    "import './style.css'; export { x } from './x'; const A = () => import(`./lazy`); const b = require('./b');";
  assert.deepEqual(moduleRequests(source, 'test.tsx', true), [
    './style.css',
    './x',
    './lazy',
    './b',
  ]);
});
test('type-only imports conservatively retain their source', () => {
  assert.deepEqual(
    moduleRequests("import type { T } from '@/lib/types'", 'test.ts', true),
    ['@/lib/types'],
  );
});
test('opaque import and glob loading cannot silently produce a green app audit', () => {
  for (const source of [
    'import(name)',
    'require(name)',
    "import.meta.glob('./*.tsx')",
  ]) {
    assert.throws(
      () => moduleRequests(source, 'app.ts', true),
      /explicit graph support/,
    );
    assert.deepEqual(moduleRequests(source, 'tool.mjs'), []);
  }
});
test('strings and comments are not mistaken for imports', () => {
  assert.deepEqual(
    moduleRequests(
      'const s = "import(\\"./fake\\")"; // import("./fake2")',
      'app.ts',
      true,
    ),
    [],
  );
});
test('unused cycles fail while lazy and cross-project edges remain reachable', () => {
  const graph = new Map([
    ['main', ['lazy']],
    ['lazy', []],
    ['test', ['helper']],
    ['helper', []],
    ['dead1', ['dead2']],
    ['dead2', ['dead1']],
  ]);
  assert.deepEqual(
    unreachableSources(
      graph,
      ['main', 'test'],
      ['main', 'lazy', 'helper', 'dead1', 'dead2'],
    ),
    ['dead1', 'dead2'],
  );
});
test('a missing declared entrypoint fails rather than shrinking the audit scope', () => {
  assert.throws(
    () => unreachableSources(new Map(), ['main'], []),
    /Missing source entrypoint/,
  );
});
