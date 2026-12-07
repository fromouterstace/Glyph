import test from 'node:test';
import assert from 'node:assert/strict';
import {
  dependencyCycles,
  moduleDependencies,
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
test('value dependencies distinguish erased imports from runtime loads', () => {
  const source = [
    "import type { T } from './import-type';",
    "import { type A, type B } from './all-types';",
    "import { type C, value } from './mixed';",
    "export type { T as U } from './export-type';",
    "export { type A, type B } from './all-export-types';",
    "export { type C, value } from './mixed-export';",
    "import type Namespace = require('./import-equals-type');",
    "import Runtime = require('./import-equals-runtime');",
    "const dynamic = import('./dynamic');",
  ].join('\n');
  assert.deepEqual(moduleDependencies(source, 'test.ts', true), [
    { specifier: './import-type', typeOnly: true },
    { specifier: './all-types', typeOnly: true },
    { specifier: './mixed', typeOnly: false },
    { specifier: './export-type', typeOnly: true },
    { specifier: './all-export-types', typeOnly: true },
    { specifier: './mixed-export', typeOnly: false },
    { specifier: './import-equals-type', typeOnly: true },
    { specifier: './import-equals-runtime', typeOnly: false },
    { specifier: './dynamic', typeOnly: false },
  ]);
  assert.deepEqual(moduleRequests(source, 'test.ts', true), [
    './import-type',
    './all-types',
    './mixed',
    './export-type',
    './all-export-types',
    './mixed-export',
    './import-equals-type',
    './import-equals-runtime',
    './dynamic',
  ]);
});
test('computed import-equals loads fail closed in production sources', () => {
  assert.throws(
    () => moduleDependencies('import Module = require(name)', 'app.ts', true),
    /computed import needs explicit graph support/,
  );
});
test('cycle discovery ignores erased edges and reports runtime cycle paths', () => {
  const graph = new Map([
    ['a', ['b']],
    ['b', ['c']],
    ['c', ['b']],
    ['isolated', []],
    ['external', ['not-scanned']],
  ]);
  assert.deepEqual(dependencyCycles(graph), [['b', 'c', 'b']]);
  const erasedTypeCycle = new Map([
    ['types-a', []],
    ['types-b', []],
  ]);
  assert.deepEqual(dependencyCycles(erasedTypeCycle), []);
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
