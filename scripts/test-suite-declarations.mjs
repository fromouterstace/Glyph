import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertRequiredTestTitles,
  registeredTestTitles,
} from './lib/suite-declarations.mjs';

test('critical-case inventory reads direct static test and it registrations', () => {
  const source = `
    import {test, it} from 'vitest';
    test('first required case', () => {});
    it(\`second required case\`, async () => {});
  `;
  const titles = registeredTestTitles(source);
  assert.deepEqual(titles, ['first required case', 'second required case']);
  assert.doesNotThrow(() =>
    assertRequiredTestTitles(titles, ['first', 'second']),
  );
  assert.throws(() => assertRequiredTestTitles(titles, ['missing']), /missing/);
});

for (const source of [
  "// test('critical case', () => {});",
  "/* test('critical case', () => {}); */",
  'const text = "test(\'critical case\', () => {});";',
  "function dormant() { test('critical case', () => {}); }",
  "if (false) { test('critical case', () => {}); }",
  "test.skip('critical case', () => {});",
  "test.only('critical case', () => {});",
  "test.todo('critical case');",
  'test(dynamicTitle, () => {});',
  "helper('critical case', () => {});",
]) {
  test(`non-registrations cannot impersonate critical coverage: ${source}`, () => {
    assert.throws(
      () =>
        assertRequiredTestTitles(registeredTestTitles(source), [
          'critical case',
        ]),
      /Missing registered regression case/,
    );
  });
}

test('malformed suite source fails the static case inventory', () => {
  assert.throws(
    () => registeredTestTitles("test('broken', () => {"),
    /Invalid test suite syntax/,
  );
});
