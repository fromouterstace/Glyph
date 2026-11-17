import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { assertDocumentationPolicy } from './lib/documentation-policy.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const paths = [
  'README.md',
  'replit.md',
  'docs/approvals/publish-constraint-repair/README.md',
  'docs/approvals/sequence-support-keys/README.md',
  ...readdirSync(resolve(root, 'docs'))
    .filter((name) => name.endsWith('.md'))
    .map((name) => `docs/${name}`),
];
const files = new Map(
  paths.map((path) => [path, readFileSync(resolve(root, path), 'utf8')]),
);
const { scripts } = JSON.parse(
  readFileSync(resolve(root, 'package.json'), 'utf8'),
);
const result = assertDocumentationPolicy({
  root,
  files,
  scripts,
  exists: (path) => existsSync(resolve(root, path)),
});
console.log(
  `Documentation gate passed: ${result.documents} files, ${result.links} local links, ${result.commands} maintained command references. Offline checks only.`,
);
