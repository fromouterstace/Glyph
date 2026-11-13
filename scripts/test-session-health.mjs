import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSessionHealth,
  retryRead,
  sessionHealth,
} from '../artifacts/glyph/src/lib/session-health.ts';

test('only session rejection pauses requests, with explicit recovery and removable observers', () => {
  const store = createSessionHealth();
  let changes = 0;
  const stop = store.subscribe(() => changes++);
  for (const error of [
    null,
    {},
    { status: 403 },
    { status: 429 },
    { status: 503 },
  ])
    store.reject(error);
  assert.equal(store.getSnapshot(), false);
  store.reject({ status: 401 });
  store.reject({ status: 401 });
  assert.equal(changes, 1);
  assert.equal(store.getSnapshot(), true);
  store.reset();
  assert.equal(changes, 2);
  stop();
  store.reject({ status: 401 });
  assert.equal(changes, 2);
  sessionHealth.reset();
  assert.equal(sessionHealth.getSnapshot(), false);
});

test('terminal client failures never automatically retry; transient reads retry at most once', () => {
  for (const status of [400, 401, 403, 404, 409, 422, 429, 499])
    assert.equal(retryRead(0, { status }), false);
  for (const error of [
    null,
    {},
    new Error('offline'),
    { status: 500 },
    { status: 503 },
  ]) {
    assert.equal(retryRead(0, error), true);
    assert.equal(retryRead(1, error), false);
  }
});
