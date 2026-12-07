import assert from 'node:assert/strict';
import ts from 'typescript';

export const sourceAuditProjects = [
  { directory: 'artifacts/glyph/src', entry: 'main.tsx', label: 'Glyph' },
  { directory: 'artifacts/api-server/src', entry: 'index.ts', label: 'API' },
];

/** Literal module edges only; reject unsupported production loading explicitly. */
function typeOnlyBindings(bindings) {
  return (
    bindings &&
    ts.isNamedImports(bindings) &&
    bindings.elements.length > 0 &&
    bindings.elements.every((element) => element.isTypeOnly)
  );
}

function importDeclarationDependency(node) {
  const clause = node.importClause;
  return {
    specifier: node.moduleSpecifier.text,
    typeOnly:
      clause?.isTypeOnly ||
      (!clause?.name && typeOnlyBindings(clause?.namedBindings)),
  };
}

function exportDeclarationDependency(node) {
  const clause = node.exportClause;
  const allTypes =
    clause &&
    ts.isNamedExports(clause) &&
    clause.elements.length > 0 &&
    clause.elements.every((element) => element.isTypeOnly);
  return {
    specifier: node.moduleSpecifier.text,
    typeOnly: !!node.isTypeOnly || allTypes,
  };
}

function importEqualsDependency(node) {
  const expression = node.moduleReference.expression;
  const literal = expression && ts.isStringLiteralLike(expression);
  return {
    specifier: literal ? expression.text : null,
    typeOnly: node.isTypeOnly,
    computed: !!expression && !literal,
  };
}

function declarationDependency(node) {
  if (
    ts.isImportDeclaration(node) &&
    node.moduleSpecifier &&
    ts.isStringLiteralLike(node.moduleSpecifier)
  )
    return importDeclarationDependency(node);
  if (
    ts.isExportDeclaration(node) &&
    node.moduleSpecifier &&
    ts.isStringLiteralLike(node.moduleSpecifier)
  )
    return exportDeclarationDependency(node);
  if (
    ts.isImportEqualsDeclaration(node) &&
    ts.isExternalModuleReference(node.moduleReference)
  )
    return importEqualsDependency(node);
  return null;
}

function callDependencies(node, file, strict, tree) {
  if (!ts.isCallExpression(node)) return [];
  const name = node.expression.getText(tree);
  const loading =
    node.expression.kind === ts.SyntaxKind.ImportKeyword || name === 'require';
  if (strict && /^import\.meta\.glob(?:Eager)?$/.test(name))
    throw new Error(`${file}: glob imports need explicit graph support`);
  if (!loading) return [];
  const argument = node.arguments[0];
  const literal = argument && ts.isStringLiteralLike(argument);
  assert.ok(
    !strict || literal,
    `${file}: computed import needs explicit graph support`,
  );
  return literal ? [{ specifier: argument.text, typeOnly: false }] : [];
}

export function moduleDependencies(source, file, strict = false) {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const dependencies = [];
  const visit = (node) => {
    const declaration = declarationDependency(node);
    if (declaration) {
      assert.ok(
        !strict || (!declaration.computed && declaration.specifier !== null),
        `${file}: computed import needs explicit graph support`,
      );
      if (declaration.specifier !== null)
        dependencies.push({
          specifier: declaration.specifier,
          typeOnly: !!declaration.typeOnly,
        });
    }
    dependencies.push(...callDependencies(node, file, strict, tree));
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return dependencies;
}

export function moduleRequests(source, file, strict = false) {
  return moduleDependencies(source, file, strict).map(
    ({ specifier }) => specifier,
  );
}

/** Return concrete back-edge paths for cycles in a directed source graph. */
export function dependencyCycles(graph) {
  const state = new Map();
  const stack = [];
  const stackIndex = new Map();
  const cycles = [];

  function visit(file) {
    state.set(file, 1);
    stackIndex.set(file, stack.length);
    stack.push(file);

    for (const dependency of graph.get(file) ?? []) {
      if (!graph.has(dependency)) continue;
      if (!state.has(dependency)) visit(dependency);
      else if (state.get(dependency) === 1) {
        const index = stackIndex.get(dependency);
        cycles.push([...stack.slice(index), dependency]);
      }
    }

    stack.pop();
    stackIndex.delete(file);
    state.set(file, 2);
  }

  for (const file of graph.keys()) if (!state.has(file)) visit(file);
  return cycles;
}

export function unreachableSources(graph, roots, targets) {
  for (const root of roots)
    assert.ok(graph.has(root), `Missing source entrypoint: ${root}`);
  const reached = new Set();
  const pending = [...roots];
  while (pending.length) {
    const file = pending.pop();
    if (reached.has(file)) continue;
    reached.add(file);
    pending.push(...(graph.get(file) ?? []));
  }
  return targets.filter((file) => !reached.has(file));
}
