import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bookingTitle,
  bookingConfirmationText,
} from '../artifacts/api-server/src/lib/calendar-booking-content.ts';

test('meeting titles use the person name and Frevana without a generic Meeting title', () => {
  assert.equal(bookingTitle('Ada Guest'), 'Ada Guest - Frevana');
});

test('winter booking confirmations display Pacific Standard Time', () => {
  const body = bookingConfirmationText({
    guestName: 'Ada Guest',
    start: '2026-11-16T17:00:00.000Z',
    end: '2026-11-16T17:30:00.000Z',
  });
  assert.match(body, /Ada Guest - Frevana/);
  assert.match(body, /9:00:00 AM PST/);
  assert.match(body, /9:30:00 AM PST/);
});

test('summer booking confirmations follow daylight saving instead of a fixed UTC offset', () => {
  const body = bookingConfirmationText({
    guestName: 'Ada Guest',
    start: '2027-06-01T16:00:00.000Z',
    end: '2027-06-01T16:30:00.000Z',
  });
  assert.match(body, /9:00:00 AM PDT/);
  assert.match(body, /9:30:00 AM PDT/);
});
