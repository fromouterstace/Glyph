import assert from 'node:assert/strict';

// These are intentionally public tracking endpoints, not account-data routes.
const publicRoutes = new Set([
  'GET /glyph/t/:token',
  'HEAD /glyph/t/:token',
  'GET /glyph/l/:token',
  'HEAD /glyph/l/:token',
  'GET /glyph/public/calendar/bookings/:token',
  'POST /glyph/public/calendar/bookings/:token',
]);

export function privateRouteCases(sources) {
  const routes = new Map();
  const declarationsSeen = new Set();
  for (const source of sources) {
    assert.doesNotMatch(
      source,
      /\b\w*[Rr]outer\.(?:all|route)\s*\(/,
      'Extend auth coverage explicitly before introducing chained/all-method routes',
    );
    const calls = [
      ...source.matchAll(
        /\b\w*[Rr]outer\.(get|head|post|put|patch|delete|options)\s*\(/g,
      ),
    ];
    const declarations = [
      ...source.matchAll(
        /\b\w*[Rr]outer\.(get|head|post|put|patch|delete|options)\s*\(\s*['"]([^'"]+)['"]/g,
      ),
    ];
    assert.equal(
      calls.length,
      declarations.length,
      'Computed route paths require explicit authentication coverage',
    );
    for (const [, verb, path] of declarations) {
      if (!path.toLowerCase().startsWith('/glyph/')) continue;
      const method = verb.toUpperCase();
      const declaration = `${method} ${path}`;
      // Express Router defaults ignore case, parameter names and a trailing slash.
      const routingKey = `${method} ${path
        .toLowerCase()
        .replace(/:\w+/g, ':parameter')
        .replace(/\/$/, '')}`;
      assert.ok(
        !declarationsSeen.has(routingKey),
        `Duplicate route declaration: ${declaration}`,
      );
      declarationsSeen.add(routingKey);
      if (publicRoutes.has(`${method} ${path}`)) continue;
      const probe = path.replace(/:(\w+)/g, (_, name) => {
        if (name === 'offset') return '0';
        if (name === 'domain') return 'smoke-company.example';
        return 'smoke-unowned';
      });
      assert.ok(!probe.includes(':'), 'Unresolved private route parameter');
      routes.set(`${method} ${path}`, { method, path: probe });
      if (method === 'GET')
        routes.set(`HEAD ${path}`, { method: 'HEAD', path: probe });
    }
  }
  return [...routes.values()];
}
