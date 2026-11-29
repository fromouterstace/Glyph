// Maintenance-only import. Never called by the running application.
import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const revision = '5e504ae11498f2b8daa30d86b7dab97b2ecd8092';
const repository = 'anthropics/knowledge-work-plugins';
const plugins = ['sales', 'marketing', 'small-business'];
const directory = new URL('../artifacts/api-server/src/data/', import.meta.url);
const digest = (text) => createHash('sha256').update(text).digest('hex');
async function request(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok)
    throw new Error(`Upstream import failed: ${response.status}`);
  return response;
}
const tree = await (
  await request(
    `https://api.github.com/repos/${repository}/git/trees/${revision}?recursive=1`,
  )
).json();
if (tree.truncated) throw new Error('Incomplete upstream tree');
const paths = tree.tree
  .filter((entry) => entry.type === 'blob')
  .filter(
    (entry) =>
      plugins.includes(entry.path.split('/')[0]) ||
      ['LICENSE', 'NOTICE'].includes(entry.path),
  )
  .map((entry) => entry.path)
  .sort();
const files = {};
for (let offset = 0; offset < paths.length; offset += 8) {
  await Promise.all(
    paths.slice(offset, offset + 8).map(async (path) => {
      const response = await request(
        `https://raw.githubusercontent.com/${repository}/${revision}/${path}`,
      );
      files[path] = await response.text();
    }),
  );
}
const ordered = Object.fromEntries(paths.map((path) => [path, files[path]]));
await mkdir(directory, { recursive: true });
await writeFile(
  new URL('anthropic-plugins.json', directory),
  JSON.stringify(
    {
      repository,
      revision,
      files: ordered,
      hashes: Object.fromEntries(
        paths.map((path) => [path, digest(files[path])]),
      ),
    },
    null,
    2,
  ) + '\n',
);
console.log(
  `Imported ${paths.length} pinned files; ${paths.filter((path) => path.endsWith('/SKILL.md')).length} skills.`,
);
