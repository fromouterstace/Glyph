import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  assertRequiredTestTitles,
  registeredTestTitles,
} from './lib/suite-declarations.mjs';

async function source(path) {
  return readFile(new URL(path, import.meta.url), 'utf8');
}

test('critical booking integration cases cannot disappear from the required suite', async () => {
  const integration = await source(
    './tests/calendar-availability-booking.integration.test.mjs',
  );
  const required = [
    'public GET never creates an event; explicit confirmation',
    'booking confirmation emails address both participants',
    'a confirmed booking queues one encrypted Salesforce conversion',
    'uncertain confirmation sends are reconciled',
    'a changed organizer mailbox cannot send',
    'confirmation storage rejects invented sent states',
    'confirmation encryption rejects payloads copied',
    'one owner has a bounded number of active offers',
    'cross-site and unconfirmed requests',
    'one owner cannot concurrently book',
    'concurrent confirmation retries for one guest',
    'an uncertain event insert can be retried',
    'Google booking quota failures keep the offer retryable',
    'expired booking links cannot reveal open times',
    'an uncertain Google 409 is reconciled',
  ];
  const titles = registeredTestTitles(integration);
  assertRequiredTestTitles(titles, required);
  for (const omitted of required)
    assert.throws(
      () =>
        assertRequiredTestTitles(
          titles.filter((title) => !title.startsWith(omitted)),
          required,
        ),
      (error) => error.message.includes(omitted),
    );
});

test('durable booking confirmations start with the managed API server', async () => {
  const [entry, runtime, workers] = await Promise.all([
    source('../artifacts/api-server/src/index.ts'),
    source('../artifacts/api-server/src/lib/api-server-runtime.ts'),
    source('../artifacts/api-server/src/lib/worker-lifecycle.ts'),
  ]);
  assert.ok(entry.includes('createProductionWorkerLifecycle()'));
  assert.ok(entry.includes('startApiServerRuntime({'));
  assert.ok(runtime.includes('runtime.server.once'));
  assert.ok(runtime.includes('workers.start()'));
  assert.ok(runtime.includes('workers.stop()'));
  assert.ok(
    workers.includes(
      "'calendar-confirmations': startCalendarConfirmationWorker",
    ),
  );
});

test('booking page UI and both calendar flows remain required smoke targets', async () => {
  const [inventory, smoke, assets] = await Promise.all([
    source('./lib/composer-test-inventory.mjs'),
    source('./lib/smoke-checks.mjs'),
    source('./lib/smoke-assets.mjs'),
  ]);
  assert.ok(inventory.includes('tests/public-calendar-booking.test.tsx'));
  assert.ok(inventory.includes('tests/calendar-availability.test.tsx'));
  assert.ok(smoke.includes('/book/${'));
  assert.ok(assets.includes("'public-calendar-booking'"));
});
