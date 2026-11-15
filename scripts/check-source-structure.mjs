import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import {
  moduleRequests,
  sourceAuditProjects,
  unreachableSources,
} from './lib/source-structure.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const files = [];
function scan(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (['node_modules', 'dist', 'build', 'generated'].includes(entry.name))
      continue;
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) scan(path);
    else if (/\.[cm]?[jt]sx?$/.test(path)) files.push(path);
  }
}
for (const directory of ['artifacts', 'extensions', 'lib', 'scripts'])
  scan(resolve(root, directory));
const projects = sourceAuditProjects.map((project) => ({
  ...project,
  prefix: resolve(root, project.directory) + '/',
  entrypoint: resolve(root, project.directory, project.entry),
}));
const isProductionSource = (file) =>
  projects.some((project) => file.startsWith(project.prefix));
const configs = new Map();
function optionsFor(file) {
  const path = ts.findConfigFile(dirname(file), ts.sys.fileExists);
  if (!configs.has(path)) {
    const parsed = path
      ? ts.readConfigFile(path, ts.sys.readFile)
      : { config: {} };
    assert.ok(
      !parsed.error,
      `Cannot read TypeScript config for ${relative(root, file)}`,
    );
    const result = ts.parseJsonConfigFileContent(
      parsed.config,
      ts.sys,
      path ? dirname(path) : root,
    );
    configs.set(path, result.options);
  }
  return configs.get(path);
}
const graph = new Map(
  files.map((file) => {
    const requests = moduleRequests(
      readFileSync(file, 'utf8'),
      file,
      isProductionSource(file),
    );
    const options = optionsFor(file);
    const dependencies = requests.flatMap((specifier) => {
      const target = ts.resolveModuleName(
        specifier,
        file,
        options,
        ts.sys,
      ).resolvedModule;
      return target ? [resolve(target.resolvedFileName)] : [];
    });
    return [file, dependencies];
  }),
);
const roots = [
  ...files.filter((file) => !isProductionSource(file)),
  ...projects.map((project) => project.entrypoint),
];
const targets = files.filter(
  (file) => isProductionSource(file) && !file.endsWith('.d.ts'),
);
const unused = unreachableSources(graph, roots, targets);
assert.deepEqual(
  unused.map((file) => relative(root, file)),
  [],
  'Unreachable app production sources',
);
const summary = projects
  .map(
    (project) =>
      `${targets.filter((file) => file.startsWith(project.prefix)).length} ${project.label}`,
  )
  .join(', ');
console.log(
  `Source structure passed: ${files.length} modules scanned; ${summary} source files reachable from app/test/config roots. No source or dependency is automatically deleted.`,
);
