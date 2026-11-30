import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sequenceStepDelay } from '../artifacts/api-server/src/lib/sequence-step-timing.ts';
import {
  individualLeadTimeZone,
  individualLocalTimeToUtc,
  defaultIndividualSchedule,
  resolveIndividualSchedules,
} from '../artifacts/api-server/src/lib/individual-sequence-schedule.ts';
import {
  individualBatchInput,
  individualStageInput,
  individualEditInput,
  individualApproveInput,
  assertIndividualRevision,
} from '../artifacts/api-server/src/lib/individual-sequence-policy.ts';

test('individual schedules resolve exact Salesforce city/state/country locally', () => {
  assert.deepEqual(
    individualLeadTimeZone({
      city: 'San Francisco',
      state: 'CA',
      country: 'US',
    }),
    { timeZone: 'America/Los_Angeles', source: 'salesforce' },
  );
  assert.equal(
    individualLeadTimeZone({
      city: 'New York',
      state: 'NY',
      country: 'United States',
    }).timeZone,
    'America/New_York',
  );
  assert.equal(
    individualLeadTimeZone({ city: 'London', country: 'United Kingdom' })
      .timeZone,
    'Europe/London',
  );
});
test('missing, unresolvable, conflicting and ambiguous locations use fixed PST', () => {
  for (const location of [
    {},
    { city: 'Springfield' },
    { city: 'San Francisco', state: 'NY', country: 'US' },
    { city: 'London', country: 'unknown country' },
    { state: 'FL', country: 'US' },
  ])
    assert.deepEqual(individualLeadTimeZone(location), {
      timeZone: 'Etc/GMT+8',
      source: 'fallback',
    });
});
test('7:31 local respects daylight saving but PST fallback is fixed in summer', () => {
  assert.equal(
    individualLocalTimeToUtc('2027-07-01', '07:31', 'America/New_York'),
    '2027-07-01T11:31:00.000Z',
  );
  assert.equal(
    individualLocalTimeToUtc('2027-01-01', '07:31', 'America/New_York'),
    '2027-01-01T12:31:00.000Z',
  );
  assert.equal(
    individualLocalTimeToUtc('2027-07-01', '07:31', 'Etc/GMT+8'),
    '2027-07-01T15:31:00.000Z',
  );
});
test('DST gaps reject and repeated times deterministically choose the earlier instant', () => {
  assert.throws(
    () => individualLocalTimeToUtc('2027-03-14', '02:30', 'America/New_York'),
    /does not exist/,
  );
  assert.equal(
    individualLocalTimeToUtc('2027-11-07', '01:30', 'America/New_York'),
    '2027-11-07T05:30:00.000Z',
  );
  assert.throws(
    () => individualLocalTimeToUtc('2027-02-30', '07:31', 'America/New_York'),
    /calendar date/,
  );
  assert.throws(
    () => individualLocalTimeToUtc('2027-01-01', '24:00', 'America/New_York'),
    /valid local/,
  );
});
test('defaults include weekends and follow calendar days across daylight-saving changes', () => {
  const steps = defaultIndividualSchedule(
    [0, 1, 1],
    'America/New_York',
    Date.parse('2027-03-13T10:00:00Z'),
  );
  assert.deepEqual(
    steps.map((step) => step.sendDate),
    ['2027-03-13', '2027-03-14', '2027-03-15'],
  );
  assert.ok(steps.every((step) => step.sendTime === '07:31'));
  const times = resolveIndividualSchedules(
    steps,
    'America/New_York',
    Date.parse('2027-03-13T10:00:00Z'),
  );
  assert.equal(Date.parse(times[1]) - Date.parse(times[0]), 23 * 3_600_000);
});
test('past and out-of-order schedules cannot be approved', () => {
  const now = Date.parse('2027-01-01T12:00:00Z');
  assert.throws(
    () =>
      resolveIndividualSchedules(
        [{ sendDate: '2026-01-01', sendTime: '07:31' }],
        'Etc/GMT+8',
        now,
      ),
    /future/,
  );
  assert.throws(
    () =>
      resolveIndividualSchedules(
        [
          { sendDate: '2027-01-02', sendTime: '07:31' },
          { sendDate: '2027-01-01', sendTime: '07:31' },
        ],
        'Etc/GMT+8',
        now,
      ),
    /step order/,
  );
});
test('batch manifest bounds and Salesforce 15/18-character aliases prevent duplicates', () => {
  const value = {
    externalId: randomUUID(),
    organizationId: '00D000000000001',
    leadIds: ['00Q000000000001'],
  };
  assert.ok(individualBatchInput.safeParse(value).success);
  assert.equal(
    individualBatchInput.safeParse({
      ...value,
      leadIds: [...value.leadIds, `${value.leadIds[0]}AAA`],
    }).success,
    false,
  );
  assert.equal(
    individualBatchInput.safeParse({
      ...value,
      leadIds: Array.from(
        { length: 201 },
        (_, i) => `00Q${String(i).padStart(12, '0')}`,
      ),
    }).success,
    false,
  );
  assert.equal(
    individualBatchInput.safeParse({ ...value, leadIds: ['003000000000001'] })
      .success,
    false,
  );
});
test('draft input accepts attributed copy but rejects send commands, unsafe links and headers', () => {
  const draft = {
    leadId: '00Q000000000001',
    steps: [{ subject: 'Hello', body: 'Personalized copy', delayDays: 0 }],
  };
  const payload = { batchId: randomUUID(), drafts: [draft] };
  assert.ok(individualStageInput.safeParse(payload).success);
  for (const change of [
    { approve: true },
    { researchSources: ['javascript:alert(1)'] },
    { researchSources: ['https://user:password@example.invalid'] },
    {
      steps: [
        {
          subject: 'Hi\r\nBcc: other@example.invalid',
          body: 'Copy',
          delayDays: 0,
        },
      ],
    },
  ])
    assert.equal(
      individualStageInput.safeParse({
        ...payload,
        drafts: [{ ...draft, ...change }],
      }).success,
      false,
    );
});
test('only current pending revisions are editable/approvable and explicit permission is mandatory', () => {
  assert.doesNotThrow(() =>
    assertIndividualRevision({ revision: 2, status: 'pending_review' }, 2),
  );
  assert.throws(
    () =>
      assertIndividualRevision({ revision: 2, status: 'pending_review' }, 1),
    /another tab/,
  );
  assert.throws(
    () => assertIndividualRevision({ revision: 2, status: 'approved' }, 2),
    /already/,
  );
  assert.equal(
    individualApproveInput.safeParse({
      revision: 1,
      permissionConfirmed: false,
    }).success,
    false,
  );
  assert.equal(
    individualEditInput.safeParse({ revision: 1, steps: [] }).success,
    false,
  );
});

test('worker timing uses approved absolute dates, preserves legacy delays, and holds corrupt schedules', () => {
  const now = Date.parse('2027-01-01T12:00:00Z');
  assert.equal(
    sequenceStepDelay(
      { delayHours: 24, scheduledAt: '2027-01-03T12:31:00Z' },
      now,
    ),
    2 * 86_400_000 + 31 * 60_000,
  );
  assert.equal(sequenceStepDelay({ delayHours: 48 }, now), 48 * 3_600_000);
  assert.equal(
    sequenceStepDelay(
      { delayHours: 24, scheduledAt: '2020-01-01T12:31:00Z' },
      now,
    ),
    60_000,
  );
  assert.ok(
    Number.isNaN(sequenceStepDelay({ delayHours: 24, scheduledAt: '' }, now)),
  );
  assert.ok(
    Number.isNaN(
      sequenceStepDelay(
        { delayHours: 24, scheduledAt: 'not a timestamp' },
        now,
      ),
    ),
  );
});
