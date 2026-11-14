import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

async function source(path) {
  return readFile(new URL(path, import.meta.url), 'utf8');
}

test('critical booking integration cases cannot disappear from the required suite', async () => {
  const integration = await source('./tests/gmail-oauth.integration.test.mjs');
  for (const title of [
    'public GET never creates an event',
    'booking confirmation emails address both participants',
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
  ])
    assert.ok(integration.includes(`test('${title}`), `Missing: ${title}`);
});

test('durable booking confirmations start with the managed API server', async () => {
  const entry = await source('../artifacts/api-server/src/index.ts');
  assert.ok(
    entry.includes('stopConfirmations = startCalendarConfirmationWorker()'),
  );
  assert.ok(entry.includes('stopConfirmations();'));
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
