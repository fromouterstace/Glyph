import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import {
  dependencyCycles,
  moduleDependencies,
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
    const dependencies = moduleDependencies(
      readFileSync(file, 'utf8'),
      file,
      isProductionSource(file),
    );
    const options = optionsFor(file);
    const resolved = dependencies.flatMap(({ specifier }) => {
      const target = ts.resolveModuleName(
        specifier,
        file,
        options,
        ts.sys,
      ).resolvedModule;
      return target ? [resolve(target.resolvedFileName)] : [];
    });
    return [file, resolved];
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
const valueGraph = new Map(
  projects.flatMap((project) => {
    const sources = files.filter(
      (file) =>
        file.startsWith(project.prefix) &&
        isProductionSource(file) &&
        !file.endsWith('.d.ts'),
    );
    return sources.map((file) => {
      const dependencies = moduleDependencies(
        readFileSync(file, 'utf8'),
        file,
        true,
      )
        .filter(({ typeOnly }) => !typeOnly)
        .flatMap(({ specifier }) => {
          const target = ts.resolveModuleName(
            specifier,
            file,
            optionsFor(file),
            ts.sys,
          ).resolvedModule;
          if (!target) return [];
          const resolved = resolve(target.resolvedFileName);
          return isProductionSource(resolved) && !resolved.endsWith('.d.ts')
            ? [resolved]
            : [];
        });
      return [file, dependencies];
    });
  }),
);
const valueCycles = dependencyCycles(valueGraph);
assert.deepEqual(
  valueCycles.map((cycle) => cycle.map((file) => relative(root, file))),
  [],
  'Runtime value-import cycles in production app sources',
);
const summary = projects
  .map(
    (project) =>
      `${targets.filter((file) => file.startsWith(project.prefix)).length} ${project.label}`,
  )
  .join(', ');
console.log(
  `Source structure passed: ${files.length} modules scanned; ${summary} source files reachable from app/test/config roots; ${valueCycles.length} production value-import cycles. No source or dependency is automatically deleted.`,
);
