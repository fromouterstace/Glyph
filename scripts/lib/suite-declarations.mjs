import assert from 'node:assert/strict';
import ts from 'typescript';

function declarationTitle(statement) {
  if (!ts.isExpressionStatement(statement)) return null;
  const call = statement.expression;
  if (
    !ts.isCallExpression(call) ||
    !ts.isIdentifier(call.expression) ||
    !['test', 'it'].includes(call.expression.text)
  )
    return null;
  const title = call.arguments[0];
  return title && ts.isStringLiteralLike(title) ? title.text : null;
}

/** Static direct registrations only; never claim this executes the suite. */
export function registeredTestTitles(source) {
  const tree = ts.createSourceFile(
    'suite.mjs',
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.JS,
  );
  assert.equal(tree.parseDiagnostics.length, 0, 'Invalid test suite syntax');
  return tree.statements
    .map(declarationTitle)
    .filter((title) => title !== null);
}

export function assertRequiredTestTitles(titles, prefixes) {
  for (const prefix of prefixes)
    assert.ok(
      titles.some((title) => title.startsWith(prefix)),
      `Missing registered regression case: ${prefix}`,
    );
}
