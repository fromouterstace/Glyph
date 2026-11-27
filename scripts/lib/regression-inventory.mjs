import assert from 'node:assert/strict';
import ts from 'typescript';

/** Parse real JSX declarations so comments cannot satisfy the route inventory. */
export function appInventory(source) {
  const tree = ts.createSourceFile(
    'App.tsx',
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  assert.equal(tree.parseDiagnostics.length, 0, 'Invalid app routing source');
  const routes = new Set();
  const chunks = new Set();
  function visit(node) {
    if (
      (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) &&
      node.tagName.getText(tree) === 'Route'
    ) {
      const path = node.attributes.properties.find(
        (item) => ts.isJsxAttribute(item) && item.name.getText(tree) === 'path',
      );
      if (path) {
        assert.ok(
          path.initializer && ts.isStringLiteral(path.initializer),
          'Computed frontend routes require explicit smoke coverage',
        );
        routes.add(path.initializer.text.replace(/\/\*\?$/, ''));
      }
    }
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length === 1 &&
      ts.isStringLiteral(node.arguments[0]) &&
      node.arguments[0].text.startsWith('@/pages/')
    )
      chunks.add(node.arguments[0].text.slice('@/pages/'.length));
    ts.forEachChild(node, visit);
  }
  visit(tree);
  assert.ok(routes.size > 0, 'No frontend routes discovered');
  assert.ok(chunks.size > 0, 'No lazy page chunks discovered');
  return { routes: [...routes], chunks: [...chunks] };
}

function routePattern(path) {
  const segments = path.split('/').map((segment) => {
    if (/^:\w+$/.test(segment)) return '[^/]+';
    assert.doesNotMatch(segment, /[:*?]/, 'Unsupported smoke route pattern');
    return segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  });
  return new RegExp(`^${segments.join('/')}$`);
}

export function assertAppSmokeInventory(source, pages, chunks) {
  const inventory = appInventory(source);
  for (const route of inventory.routes)
    assert.ok(
      pages.some((page) => routePattern(route).test(page)),
      `Frontend route missing from smoke: ${route}`,
    );
  for (const chunk of inventory.chunks)
    assert.ok(
      chunks.includes(chunk),
      `Lazy page missing from required smoke assets: ${chunk}`,
    );
  return inventory;
}
