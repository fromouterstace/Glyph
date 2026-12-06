import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isCalendarClickUrl,
  normalizeCalendarClickUrl,
  salesforceCalendarClickField,
  singleRecipientEmail,
} from '../artifacts/api-server/src/lib/salesforce-calendar-click-policy.ts';

const calendarUrl = 'https://calendar.notion.so/meet/owner/chat';

test('normalizes HTTPS link identity without query tracking parameters', () => {
  assert.equal(
    normalizeCalendarClickUrl(`${calendarUrl}?source=email`),
    calendarUrl,
  );
  assert.equal(
    isCalendarClickUrl(`${calendarUrl}?source=email`, calendarUrl),
    true,
  );
  assert.equal(
    isCalendarClickUrl(`${calendarUrl}/other`, calendarUrl),
    false,
  );
  assert.equal(isCalendarClickUrl(null, calendarUrl), false);
  assert.equal(isCalendarClickUrl(calendarUrl, ''), false);
});

test('rejects insecure or ambiguous configured URLs', () => {
  for (const value of [
    'http://calendar.notion.so/meet/owner/chat',
    'https://user@calendar.notion.so/meet/owner/chat',
    'https://calendar.notion.so/meet/owner/chat#fragment',
    'https://calendar.notion.so/',
    'not a URL',
  ])
    assert.equal(normalizeCalendarClickUrl(value), null, value);
});

test('requires an exactly-one-recipient message before Salesforce matching', () => {
  assert.equal(
    singleRecipientEmail({
      recipientEmail: 'lead@example.invalid',
      toEmails: ['Lead@example.invalid', 'lead@example.invalid'],
      ccEmails: [],
      bccEmails: [],
    }),
    'lead@example.invalid',
    'duplicate casing of one address still represents one recipient',
  );
  assert.equal(
    singleRecipientEmail({
      recipientEmail: 'lead@example.invalid',
      toEmails: ['lead@example.invalid'],
      ccEmails: ['second@example.invalid'],
      bccEmails: [],
    }),
    null,
  );
  assert.equal(
    singleRecipientEmail({
      recipientEmail: 'other@example.invalid',
      toEmails: ['lead@example.invalid'],
      ccEmails: [],
      bccEmails: [],
    }),
    null,
  );
  assert.equal(
    singleRecipientEmail({
      recipientEmail: 'not-an-email',
      toEmails: ['not-an-email'],
      ccEmails: [],
      bccEmails: [],
    }),
    null,
  );
  assert.equal(
    singleRecipientEmail({
      recipientEmail: `${'a'.repeat(250)}@example.invalid`,
      toEmails: [`${'a'.repeat(250)}@example.invalid`],
      ccEmails: [],
      bccEmails: [],
    }),
    null,
  );
  assert.equal(salesforceCalendarClickField, 'Calendar_to_LinkedIn_Task__c');
});
