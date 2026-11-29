// Generate the additive review artifacts, never execute database SQL.
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const root = new URL('../', import.meta.url);
const directory = new URL('lib/db/schema-reviews/', root);
const schema = {};
for (const name of (
  await readdir(new URL('lib/db/src/schema/', root))
).sort()) {
  const path = `lib/db/src/schema/${name}`;
  schema[path] = digest(await readFile(new URL(path, root)));
}
const shape = JSON.parse(
  execFileSync(
    'pnpm',
    [
      '--filter',
      '@workspace/scripts',
      'exec',
      'tsx',
      '../lib/db/schema-review.mjs',
    ],
    { cwd: root, encoding: 'utf8', timeout: 30000 },
  ),
);
const sql = await readFile(new URL('0028.sql', directory));
const review = {
  version: 28,
  phase: 'expand',
  reason:
    'Persist private, owner-scoped Anthropic skill runs with bounded queue recovery.',
  compatibility:
    'One empty additive table and three indexes. No existing data changed, startup DDL, shared reads, backfill or external actions. State and owner checks are application-enforced.',
  recovery:
    'Stop the skill worker and disable the entrypoint; retain saved history. Development application requires explicit approval. Production needs separate Publish diff review, grants review and recovery evidence; none is claimed here.',
  schema,
  planSha256: digest(sql),
};
await writeFile(
  new URL('0028.json', directory),
  JSON.stringify(review, null, 2) + '\n',
);
await writeFile(
  new URL('0028.shape.json', directory),
  JSON.stringify(shape, null, 2) + '\n',
);
