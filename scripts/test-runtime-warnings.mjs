import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import {
  warningFrames,
  observeRuntimeWarnings,
} from '../artifacts/api-server/src/lib/runtime-warnings.ts';

test('warning sampling is bounded, removable and excludes raw private content', () => {
  const source = new EventEmitter();
  let now = 0;
  const records = [];
  const stop = observeRuntimeWarnings(
    { warn: (record) => records.push(record) },
    source,
    () => now,
  );
  const warning = Object.assign(new Error('PRIVATE_MESSAGE'), {
    name: 'MaxListenersExceededWarning',
    type: 'timeout',
    count: 11,
    stack:
      'PRIVATE_MESSAGE\n at fn (/root/node_modules/httpxy/dist/index.mjs:278:10)',
  });
  source.emit('warning', new Error('unrelated'));
  source.emit('warning', warning);
  source.emit('warning', warning);
  assert.equal(records.length, 1);
  now = 60_000;
  source.emit('warning', warning);
  assert.equal(records[1].suppressed, 1);
  assert.deepEqual(records[0].frames, [
    { module: 'httpxy', location: 'index.mjs:278:10' },
  ]);
  assert.equal(JSON.stringify(records).includes('PRIVATE_MESSAGE'), false);
  stop();
  assert.equal(source.listenerCount('warning'), 0);
});

test('warning frames omit unrecognized payloads and clamp stack size', () => {
  assert.deepEqual(warningFrames(undefined), []);
  assert.deepEqual(warningFrames('private\nprivate@example.invalid'), []);
  const stack =
    'private\n' + 'at fn (/node_modules/library/index.js:1:2)\n'.repeat(30);
  assert.equal(warningFrames(stack).length, 8);
});
