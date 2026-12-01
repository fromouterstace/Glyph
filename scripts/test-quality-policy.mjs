import test from 'node:test';
import assert from 'node:assert/strict';
import {
  unitFiles,
  assertQualityChainInventory,
  requiredQualityChains,
} from './lib/test-policy.mjs';
import { readFileSync } from 'node:fs';
import { resolveTrackingOrigin } from '../artifacts/api-server/src/lib/tracking-origin.ts';

test('every quality/release stage remains mandatory and ordered', () => {
  const { scripts } = JSON.parse(
    readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
  );
  assert.doesNotThrow(() => assertQualityChainInventory(scripts));
  for (const [runner, stages] of Object.entries(requiredQualityChains)) {
    for (const omitted of stages)
      assert.throws(
        () =>
          assertQualityChainInventory({
            ...scripts,
            [runner]: stages
              .filter((stage) => stage !== omitted)
              .map((stage) => `pnpm ${stage}`)
              .join(' && '),
          }),
        /required gate/,
      );
    assert.throws(
      () =>
        assertQualityChainInventory({
          ...scripts,
          [runner]: [...stages]
            .reverse()
            .map((stage) => `pnpm ${stage}`)
            .join(' && '),
        }),
      /required gate/,
    );
  }
});

test('quality/release commands cannot swallow gate failures or run stages in parallel', () => {
  const { scripts } = JSON.parse(
    readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
  );
  for (const separator of [' || ', '; ', ' | ', ' & '])
    assert.throws(
      () =>
        assertQualityChainInventory({
          ...scripts,
          'check:all': requiredQualityChains['check:all']
            .map((stage) => `pnpm ${stage}`)
            .join(separator),
        }),
      /fail-closed/,
    );
  assert.throws(
    () =>
      assertQualityChainInventory({
        ...scripts,
        check: `${scripts.check} || true`,
      }),
    /fail-closed/,
  );
});

test('new conventionally named unit tests are automatically included', () => {
  assert.deepEqual(unitFiles(['test-new-bug.mjs', 'new-rule.test.mjs']), [
    'new-rule.test.mjs',
    'test-new-bug.mjs',
  ]);
});

test('unit discovery excludes contract, integration, and end-to-end suites', () => {
  assert.deepEqual(
    unitFiles([
      'database.integration.test.mjs',
      'tracking-journey.e2e.test.mjs',
      'test-tracking-http.mjs',
      'test-gmail-background.mjs',
      'test-gmail-extension.mjs',
      'tracking-origin.contract.test.mjs',
      'run-unit-tests.mjs',
    ]),
    [],
  );
});

test('live MCP HTTP checks require the HTTP runner, not the offline unit suite', () => {
  assert.deepEqual(unitFiles(['test-mcp-http.mjs']), []);
});

test('origin canonicalization is idempotent over the fixed host domain', () => {
  for (let n = 0; n < 32; n++) {
    const host = `GLYPH-${n}.Example`;
    const canonical = resolveTrackingOrigin(`https://${host}:443/`);
    assert.equal(resolveTrackingOrigin(canonical), canonical, host);
    assert.equal(canonical, `https://${host.toLowerCase()}`, host);
  }
});

test('distinct environments cannot own the same tracking tokens over the fixed host domain', () => {
  for (let n = 0; n < 32; n++) {
    const host = `GLYPH-${n}.Example`;
    assert.throws(
      () =>
        resolveTrackingOrigin(`https://${host}`, `https://other-${n}.example`),
      undefined,
      host,
    );
  }
});
