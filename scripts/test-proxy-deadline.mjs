import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import FakeTimers from '@sinonjs/fake-timers';
import { armProxyDeadline } from '../artifacts/api-server/src/lib/proxy-deadline.ts';

test('completed and aborted proxy requests release deadlines and listeners', () => {
  const clock = FakeTimers.install();
  try {
    for (const event of ['finish', 'close']) {
      const res = new EventEmitter();
      const cleanup = armProxyDeadline({ destroy: assert.fail }, res);
      res.emit(event);
      cleanup();
      assert.equal(res.listenerCount('finish'), 0);
      assert.equal(res.listenerCount('close'), 0);
      assert.equal(clock.countTimers(), 0);
    }
  } finally {
    clock.uninstall();
  }
});

test('a stalled proxy request is destroyed once at the bounded deadline', () => {
  const clock = FakeTimers.install();
  try {
    const res = new EventEmitter();
    let destroyed = 0;
    armProxyDeadline(
      {
        destroy: () => {
          destroyed++;
          res.emit('close');
        },
      },
      res,
    );
    clock.tick(14_999);
    assert.equal(destroyed, 0);
    clock.tick(1);
    assert.equal(destroyed, 1);
    assert.equal(clock.countTimers(), 0);
  } finally {
    clock.uninstall();
  }
});
