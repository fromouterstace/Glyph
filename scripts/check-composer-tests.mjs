import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  assertComposerInventory,
  assertRunnerInventory,
  assertReviewedSuiteInventory,
  assertDedicatedSuiteInventory,
} from './lib/composer-test-inventory.mjs';
import { assertQualityChainInventory } from './lib/test-policy.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
try {
  assertQualityChainInventory(
    JSON.parse(
      await readFile(new URL('../package.json', import.meta.url), 'utf8'),
    ).scripts,
  );
  assertRunnerInventory(
    JSON.parse(
      await readFile(new URL('./package.json', import.meta.url), 'utf8'),
    ).scripts,
  );
  assertDedicatedSuiteInventory(await readdir(new URL('.', import.meta.url)));
  for (const [layer, workspace, config, directory, suffix] of [
    [
      'ui',
      '@workspace/glyph',
      'vitest.config.ts',
      'artifacts/glyph/tests',
      '.test.tsx',
    ],
    [
      'integration',
      '@workspace/scripts',
      'vitest.integration.config.mts',
      'scripts/tests',
      '.integration.test.mjs',
    ],
  ]) {
    const result = spawnSync(
      'pnpm',
      [
        '--filter',
        workspace,
        'exec',
        'vitest',
        'list',
        '--config',
        config,
        '--filesOnly',
        '--json',
      ],
      {
        cwd: root,
        env: { ...process.env, NODE_ENV: 'test' },
        encoding: 'utf8',
        timeout: 30_000,
      },
    );
    if (result.error || result.status !== 0)
      throw new Error(
        `${layer} composer discovery failed: ${result.error?.message ?? result.stderr}`,
      );
    assertComposerInventory(layer, JSON.parse(result.stdout), root);
    const files = await readdir(resolve(root, directory), { recursive: true });
    assertReviewedSuiteInventory(
      layer,
      files
        .filter((file) => file.endsWith(suffix))
        .map((file) => `${directory}/${file.replaceAll('\\', '/')}`),
    );
  }
  console.log(
    'All maintained UI/service suites are reviewed and discovered; dedicated runners retain their critical boundaries.',
  );
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
