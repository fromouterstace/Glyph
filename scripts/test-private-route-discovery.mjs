import test from 'node:test';
import assert from 'node:assert/strict';
import { privateRouteCases } from './lib/private-route-discovery.mjs';

test('discovers multiline route declarations and adds GET HEAD parity', () => {
  assert.deepEqual(
    privateRouteCases([
      "router.get(\n '/glyph/messages/:id/events/:offset', handler);",
      "glyphRouter.patch('/glyph/companies/:domain', handler);",
    ]),
    [
      { method: 'GET', path: '/glyph/messages/smoke-unowned/events/0' },
      { method: 'HEAD', path: '/glyph/messages/smoke-unowned/events/0' },
      { method: 'PATCH', path: '/glyph/companies/smoke-company.example' },
    ],
  );
});

test('only exact public tracking declarations and non-Glyph routes are excluded', () => {
  const routes = privateRouteCases([
    "router.get('/glyph/t/:token', handlePixel);",
    "router.head('/glyph/t/:token', handlePixel);",
    "router.get('/glyph/l/:token', handleClick);",
    "router.get('/healthz', health);",
    "router.post('/glyph/t/management', privateHandler);",
  ]);
  assert.deepEqual(routes, [{ method: 'POST', path: '/glyph/t/management' }]);
});

test('new private routes cannot be absent from the generated probe list', () => {
  const old = "router.get('/glyph/contacts', handler);";
  const added = `${old}\nrouter.delete('/glyph/attachments/:id', handler);`;
  assert.equal(privateRouteCases([old]).length, 2);
  assert.ok(
    privateRouteCases([added]).some(
      (r) =>
        r.method === 'DELETE' && r.path === '/glyph/attachments/smoke-unowned',
    ),
  );
});

test('unsupported route declaration styles fail instead of shrinking the inventory', () => {
  for (const source of [
    'router.get(computedPath, handler);',
    "router.all('/glyph/private', handler);",
    "router.route('/glyph/private').get(handler);",
  ])
    assert.throws(() => privateRouteCases([source]), /coverage/);
});

test('duplicate route declarations cannot silently overwrite their coverage case', () => {
  for (const path of ['/glyph/companies', '/glyph/t/:token']) {
    const source = `router.get('${path}', handler);`;
    assert.throws(
      () => privateRouteCases([source, source]),
      /Duplicate route declaration/,
    );
  }
});

test('an explicit HEAD handler can safely override Express GET fallback', () => {
  const routes = privateRouteCases([
    "router.head('/glyph/gmail/oauth/callback', denyHead);",
    "router.get('/glyph/gmail/oauth/callback', handleCallback);",
  ]);
  assert.deepEqual(routes.map(({ method }) => method).sort(), ['GET', 'HEAD']);
});

test('parameter renaming, case and trailing slash do not disguise a duplicate', () => {
  const canonical = "router.get('/glyph/messages/:id', handler);";
  for (const path of [
    '/glyph/messages/:messageId',
    '/GLYPH/MESSAGES/:id',
    '/glyph/messages/:id/',
  ]) {
    assert.throws(
      () =>
        privateRouteCases([canonical, `router.get('${path}', otherHandler);`]),
      /Duplicate route declaration/,
    );
  }
});

test('case variants of private Glyph paths cannot evade auth discovery', () => {
  assert.deepEqual(
    privateRouteCases(["router.post('/GLYPH/PRIVATE', handler);"]),
    [{ method: 'POST', path: '/GLYPH/PRIVATE' }],
  );
});
