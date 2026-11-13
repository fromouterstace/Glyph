import test from 'node:test';
import assert from 'node:assert/strict';
import {
  publicMessage,
  publicEvent,
} from '../artifacts/api-server/src/lib/message-presentation.ts';

test('shared signals show an aggregate label and retain owner-visible recipient roles', () => {
  const shared = {
    ...message('shared'),
    toEmails: ['to@example.invalid'],
    ccEmails: ['cc@example.invalid'],
    bccEmails: ['hidden@example.invalid'],
  };
  const result = publicMessage(shared, emptySignals);
  assert.equal(result.recipientName, 'Shared message (3 recipients)');
  assert.deepEqual(result.bccEmails, ['hidden@example.invalid']);
  const activity = publicEvent(event('load', shared.id, 'open'), shared);
  assert.equal(activity.recipientName, 'Shared message (3 recipients)');
  assert.equal('bccEmails' in activity, false);
  const hiddenOnly = publicEvent(event('load', shared.id, 'open'), {
    ...shared,
    toEmails: [],
    ccEmails: [],
  });
  assert.equal(hiddenOnly.recipientEmail, '');
  assert.equal(hiddenOnly.recipientName, 'Bcc message');
});

const time = new Date('2026-11-04T12:00:00.000Z');
const emptySignals = { opens: 0, clicks: 0, replies: 0, lastActivityAt: null };
const message = (id) => ({
  id,
  ownerId: 'owner',
  recipientName: 'Recipient',
  recipientEmail: 'recipient@example.invalid',
  subject: 'Proposal',
  body: 'Hello',
  createdAt: time,
  sentAt: null,
  trackOpens: true,
  trackClicks: true,
  status: 'draft',
  deliverySource: 'web',
});
const event = (id, messageId, type, overrides = {}) => ({
  id,
  messageId,
  type,
  occurredAt: time,
  automated: false,
  source: 'Fixture',
  url: null,
  read: false,
  ...overrides,
});

test('message projection preserves the database summary without mutating it', () => {
  const summary = Object.freeze({
    opens: 2,
    clicks: 3,
    replies: 1,
    lastActivityAt: time,
  });
  const result = publicMessage(message('first'), summary);
  assert.deepEqual(
    [result.id, result.opens, result.clicks, result.replies],
    ['first', 2, 3, 1],
  );
  assert.equal(result.lastActivityAt, time.toISOString());
});

test('a message without events has zero signals and no invented activity time', () => {
  const row = publicMessage(message('draft'), emptySignals);
  assert.deepEqual(
    [row.opens, row.clicks, row.replies, row.lastActivityAt, row.sentAt],
    [0, 0, 0, null, null],
  );
});

test('message projection keeps confirmed send time independent of engagement', () => {
  const row = publicMessage({ ...message('own'), sentAt: time }, emptySignals);
  assert.equal(row.opens + row.clicks + row.replies, 0);
  assert.equal(row.sentAt, time.toISOString());
});

test('SQL string timestamps are serialized consistently with Date summaries', () => {
  const summary = { ...emptySignals, lastActivityAt: time.toISOString() };
  assert.equal(
    publicMessage(message('own'), summary).lastActivityAt,
    time.toISOString(),
  );
});
