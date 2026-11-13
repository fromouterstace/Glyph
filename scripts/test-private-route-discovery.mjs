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
