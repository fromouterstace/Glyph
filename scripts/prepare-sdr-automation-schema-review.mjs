// Prepare additive review evidence only. Never execute SQL or rewrite a review.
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
const sql = await readFile(new URL('0029.sql', directory));
const review = {
  version: 29,
  phase: 'expand',
  reason:
    'Retain acquired research evidence, owner-specific new-company consent/discovery, and revision-bound human-reviewed SDR outreach.',
  compatibility:
    'Three empty additive tables, six indexes, a nullable research-evidence text column and a false-default automation flag. No data deletion, rewrites, startup DDL, historical paid backfill, approval or enrollment. Existing manual sequences and research retain their meaning. New approval/ownership rules are enforced by application transactions.',
  recovery:
    'Disable owner automation and stop the research worker; retain all history and drafts. Development application needs explicit user approval. Production remains Publish-only with separately reviewed diff, grants and recovery evidence. No production application or restoration is claimed.',
  schema,
  planSha256: digest(sql),
};
await writeFile(
  new URL('0029.json', directory),
  JSON.stringify(review, null, 2) + '\n',
  { flag: 'wx' },
);
await writeFile(
  new URL('0029.shape.json', directory),
  JSON.stringify(shape, null, 2) + '\n',
  { flag: 'wx' },
);
