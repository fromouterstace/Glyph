import assert from 'node:assert/strict';
import ts from 'typescript';

export const sourceAuditProjects = [
  { directory: 'artifacts/glyph/src', entry: 'main.tsx', label: 'Glyph' },
  { directory: 'artifacts/api-server/src', entry: 'index.ts', label: 'API' },
];

/** Literal module edges only; reject unsupported production loading explicitly. */
function declarationModule(node) {
  if (
    (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
    node.moduleSpecifier &&
    ts.isStringLiteralLike(node.moduleSpecifier)
  )
    return node.moduleSpecifier.text;
  return null;
}

export function moduleRequests(source, file, strict = false) {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const requests = [];
  const visit = (node) => {
    const module = declarationModule(node);
    if (module !== null) requests.push(module);
    if (ts.isCallExpression(node)) {
      const name = node.expression.getText(tree);
      const loading =
        node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        name === 'require';
      if (strict && /^import\.meta\.glob(?:Eager)?$/.test(name))
        throw new Error(`${file}: glob imports need explicit graph support`);
      if (loading) {
        const argument = node.arguments[0];
        const literal = argument && ts.isStringLiteralLike(argument);
        assert.ok(
          !strict || literal,
          `${file}: computed import needs explicit graph support`,
        );
        if (literal) requests.push(argument.text);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return requests;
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
