import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstat, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { format } from 'prettier';

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../artifacts/api-server/src/anthropic-skills',
);
const sourceRoot = path.join(root, 'source');
const sourceCommit = '5e504ae11498f2b8daa30d86b7dab97b2ecd8092';
const expectedTreeSha256 =
  '7b9433144336d743d7f5ce1e2d175a25408d62bfe47fb68eb3c1a8ce8447aff9';
const plugins = ['sales', 'marketing', 'small-business'];
const manifestPath = path.join(root, 'manifest.json');
const catalogPath = path.join(root, 'catalog.ts');

function sha256(text) {
  return createHash('sha256').update(text).digest('hex');
}

async function listFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...(await listFiles(fullPath)));
    else if (entry.isFile())
      files.push(path.relative(sourceRoot, fullPath).split(path.sep).join('/'));
  }
  return files;
}

async function buildSnapshot() {
  const files = await listFiles(sourceRoot);
  const contents = {};
  const hashes = {};
  for (const file of files) {
    const text = await readFile(path.join(sourceRoot, file), 'utf8');
    contents[file] = text;
    hashes[file] = sha256(text);
  }
  return {
    catalog: { sourceCommit, files: contents },
    manifest: {
      repository: 'https://github.com/anthropics/knowledge-work-plugins',
      sourceCommit,
      pluginDirectories: plugins,
      skillCount: files.filter((file) => file.endsWith('/SKILL.md')).length,
      sourceTreeSha256: sha256(JSON.stringify(hashes)),
      files: hashes,
    },
  };
}

async function internalMarkdownLinks(file, text) {
  const references = [];
  for (const match of text.matchAll(/!?\[[^\]]*]\(([^)]+)\)/g)) {
    const target = match[1].trim().split('#', 1)[0];
    if (
      !target ||
      /^(?:https?:|mailto:|#)/i.test(target) ||
      /^[a-z\d-]+(?:\.[a-z\d-]+)+\//i.test(target)
    )
      continue;
    const decoded = decodeURIComponent(target);
    const absolute = path.resolve(sourceRoot, path.dirname(file), decoded);
    assert.ok(
      absolute === sourceRoot ||
        absolute.startsWith(`${sourceRoot}${path.sep}`),
      `Reference escapes the vendored plugin tree: ${file} -> ${target}`,
    );
    references.push(absolute);
  }
  return references;
}

async function verifyLinks(catalog) {
  for (const [file, text] of Object.entries(catalog.files)) {
    if (!file.endsWith('.md')) continue;
    for (const target of await internalMarkdownLinks(file, text)) {
      try {
        await lstat(target);
      } catch {
        assert.fail(
          `Broken local reference in the pinned source: ${file} -> ${path.relative(sourceRoot, target)}`,
        );
      }
    }
  }
}

async function main() {
  const { catalog, manifest } = await buildSnapshot();
  const skillFiles = Object.keys(catalog.files).filter((file) =>
    file.endsWith('/SKILL.md'),
  );
  const catalogSource = `// Generated from the pinned Anthropic plugin source tree.
// prettier-ignore
export default JSON.parse(${JSON.stringify(JSON.stringify(catalog))}) as {
  sourceCommit: string;
  files: Record<string, string>;
};
`;
  assert.deepEqual(
    Object.keys(catalog.files)
      .map((file) => file.split('/')[0])
      .filter((plugin) => plugins.includes(plugin))
      .filter((plugin, index, list) => list.indexOf(plugin) === index)
      .sort(),
    [...plugins].sort(),
    'The vendored plugin set changed.',
  );
  assert.equal(
    manifest.skillCount,
    88,
    'The reviewed Anthropic inventory must contain all 88 skills.',
  );
  assert.equal(
    manifest.sourceTreeSha256,
    expectedTreeSha256,
    'The complete pinned Anthropic source tree changed or is incomplete.',
  );
  assert.deepEqual(
    Object.fromEntries(
      plugins.map((plugin) => [
        plugin,
        skillFiles.filter((file) => file.startsWith(`${plugin}/`)).length,
      ]),
    ),
    { sales: 36, marketing: 8, 'small-business': 44 },
    'The reviewed source distribution changed.',
  );
  for (const plugin of plugins) {
    assert.ok(
      catalog.files[`${plugin}/.claude-plugin/plugin.json`],
      `${plugin} manifest is missing.`,
    );
  }
  assert.ok(catalog.files['LICENSE'], 'The upstream root license is missing.');
  await verifyLinks(catalog);

  if (process.argv.includes('--write')) {
    await writeFile(catalogPath, catalogSource);
    await writeFile(
      manifestPath,
      await format(JSON.stringify(manifest), { parser: 'json' }),
    );
  } else {
    const checkedCatalog = await readFile(catalogPath, 'utf8');
    const checkedManifest = JSON.parse(await readFile(manifestPath, 'utf8'));
    assert.equal(
      checkedCatalog,
      catalogSource,
      'The generated skill catalog differs from its vendored source.',
    );
    assert.equal(
      JSON.stringify(checkedManifest),
      JSON.stringify(manifest),
      'The skill source manifest differs from its vendored source.',
    );
  }

  console.log(
    `Anthropic skill library verified: ${skillFiles.length} skills, ${Object.keys(catalog.files).length} pinned files at ${sourceCommit}.`,
  );
}

main().catch((error) => {
  console.error(
    error instanceof Error ? error.message : 'Skill library check failed.',
  );
  process.exitCode = 1;
});
