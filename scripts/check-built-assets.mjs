import { checkBuiltAssets } from './lib/built-assets.mjs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

try {
  const result = await checkBuiltAssets(
    process.argv[2],
    process.env.BASE_PATH || '/',
  );
  execFileSync(
    process.execPath,
    [
      new URL('./check-extension-package.mjs', import.meta.url).pathname,
      resolve(process.argv[2], 'glyph-extension.zip'),
    ],
    { stdio: 'inherit' },
  );
  console.log(
    `Built asset graph and extension ZIP passed (extension ${result.extensionVersion}).`,
  );
} catch (error) {
  console.error(`Built artifact gate failed: ${error.message}`);
  process.exitCode = 1;
}
