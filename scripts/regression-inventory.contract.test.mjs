import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  assertAppSmokeInventory,
  appInventory,
} from './lib/regression-inventory.mjs';
import { pages } from './lib/smoke-checks.mjs';
import { APP_FEATURE_CHUNKS } from './lib/smoke-assets.mjs';
import { protectedPages } from './lib/route-chunks.mjs';

const app = readFileSync(
  new URL('../artifacts/glyph/src/components/app-routes.tsx', import.meta.url),
  'utf8',
);
const chunks = APP_FEATURE_CHUNKS;
test('all declared frontend routes and lazy pages participate in release smoke', () => {
  const inventory = assertAppSmokeInventory(app, pages, chunks);
  assert.deepEqual(
    new Set(protectedPages),
    new Set(inventory.chunks.map((chunk) => `src/pages/${chunk}.tsx`)),
    'Every lazy page must retain its independent compiled-route gate',
  );
  for (const route of [
    '/settings/admin',
    '/sequences',
    '/sequences/:id',
    '/book/:token',
  ])
    assert.ok(
      inventory.routes.includes(route),
      `Missing route discovery: ${route}`,
    );
});
test('every omitted route causes the real app inventory to fail', () => {
  for (const route of appInventory(app).routes) {
    const escaped = route
      .replace(/\/\*\?$/, '')
      .split('/')
      .map((segment) => (segment.startsWith(':') ? '[^/]+' : segment))
      .join('/');
    assert.throws(
      () =>
        assertAppSmokeInventory(
          app,
          pages.filter((page) => !new RegExp(`^${escaped}$`).test(page)),
          chunks,
        ),
      /Frontend route missing from smoke/,
    );
  }
});
test('every omitted lazy chunk fails even when its HTML shell still works', () => {
  for (const chunk of appInventory(app).chunks)
    assert.throws(
      () =>
        assertAppSmokeInventory(
          app,
          pages,
          chunks.filter((item) => item !== chunk),
        ),
      /Lazy page missing/,
    );
});
test('new or computed routes cannot silently escape smoke inventory', () => {
  assert.throws(
    () =>
      assertAppSmokeInventory(
        `${app}\nconst extra = <Route path="/new-feature" />;`,
        pages,
        chunks,
      ),
    /Frontend route missing/,
  );
  assert.throws(
    () => appInventory(`${app}\nconst extra = <Route path={dynamic} />;`),
    /Computed frontend routes/,
  );
});
test('comments cannot impersonate routes and malformed JSX fails closed', () => {
  assert.ok(
    !appInventory(`${app}\n// <Route path="/not-a-route" />`).routes.includes(
      '/not-a-route',
    ),
  );
  assert.throws(
    () => appInventory(`${app}\nconst broken = <Route`),
    /Invalid app routing source/,
  );
});
