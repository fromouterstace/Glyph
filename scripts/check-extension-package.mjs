import { readFile, readdir } from 'node:fs/promises';
import { assertExtensionArchive } from './lib/extension-archive.mjs';

try {
  const source = new URL('../extensions/glyph-gmail/', import.meta.url);
  const expected = new Map(
    await Promise.all(
      (await readdir(source)).map(async (name) => [
        name,
        await readFile(new URL(name, source)),
      ]),
    ),
  );
  const archive =
    process.argv[2] ??
    new URL('../artifacts/glyph/public/glyph-extension.zip', import.meta.url);
  const manifest = assertExtensionArchive(await readFile(archive), expected);
  console.log(
    `Extension ${manifest.version}: ZIP matched all ${expected.size} reviewed source files.`,
  );
} catch (error) {
  console.error(`Extension package gate failed: ${error.message}`);
  process.exitCode = 1;
}
