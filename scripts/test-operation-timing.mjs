import test from 'node:test';
import assert from 'node:assert/strict';
import { operationTiming } from '../artifacts/api-server/src/lib/operation-timing.ts';

test('slow operations record fixed phase durations without private request data', async () => {
  let now = 0;
  const events = [];
  const timer = operationTiming(
    'label_import',
    (data) => events.push(data),
    () => now,
  );
  const result = await timer.measure('provider', async () => {
    now += 1_200;
    return 42;
  });
  await timer.measure('storage', async () => {
    now += 20;
  });
  timer.finish(true);
  assert.equal(result, 42);
  assert.deepEqual(events, [
    {
      operation: 'label_import',
      outcome: 'completed',
      durationMs: 1_220,
      mailboxMs: 0,
      providerMs: 1_200,
      storageMs: 20,
      conversationMs: 0,
    },
  ]);
});

test('reply sync distinguishes conversation recovery from mailbox and provider work', async () => {
  let now = 0;
  const events = [];
  const timer = operationTiming(
    'reply_sync',
    (event) => events.push(event),
    () => now,
  );
  await timer.measure('conversation', async () => {
    now += 1_600;
  });
  timer.finish(true);
  assert.equal(events[0].operation, 'reply_sync');
  assert.equal(events[0].conversationMs, 1_600);
  assert.equal(events[0].providerMs, 0);
});

test('request timing captures sequential native and reply phases including a failed reply', async () => {
  let now = 0;
  const events = [];
  const timer = operationTiming(
    'native_sync_request',
    (event) => events.push(event),
    () => now,
  );
  await timer.measure('native', async () => {
    now += 750;
  });
  await assert.rejects(
    timer.measure('reply', async () => {
      now += 1_500;
      throw new Error('PRIVATE_REPLY_DETAILS');
    }),
  );
  timer.finish(false);
  assert.equal(events.length, 1);
  assert.equal(events[0].nativeMs, 750);
  assert.equal(events[0].replyMs, 1_500);
  assert.equal(events[0].durationMs, 2_250);
  assert.equal(events[0].outcome, 'failed');
  assert.equal(JSON.stringify(events).includes('PRIVATE_REPLY_DETAILS'), false);
});

test('fast successful operations stay quiet and failed work is timed without logging its error', async () => {
  let now = 0;
  const events = [];
  const timer = operationTiming(
    'native_sync',
    (data) => events.push(data),
    () => now,
  );
  timer.finish(true);
  assert.equal(events.length, 0);
  await assert.rejects(
    timer.measure('mailbox', async () => {
      now += 12;
      throw new Error('PRIVATE_PROVIDER_RESPONSE');
    }),
  );
  timer.finish(false);
  assert.equal(events[0].mailboxMs, 12);
  assert.equal(
    JSON.stringify(events).includes('PRIVATE_PROVIDER_RESPONSE'),
    false,
  );
});
