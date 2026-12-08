import { expect, it } from 'vitest';
import {
  isSelectionCurrent,
  mergeSelectionIds,
  salesforceRecordIdKey,
  toggleSelectionId,
} from '@/lib/audience-selection';

const lead15 = '00Q000000000001';
const lead18 = `${lead15}AAA`;

it('fences selection by scope, Salesforce organization and signed-in user', () => {
  const stored = {
    scope: 'report-a:fingerprint-a',
    organizationId: '00D000000000001',
    userId: 'owner-a',
  };
  expect(isSelectionCurrent(stored, stored)).toBe(true);
  expect(isSelectionCurrent(stored, { ...stored, scope: 'report-b' })).toBe(
    false,
  );
  expect(
    isSelectionCurrent(stored, {
      ...stored,
      organizationId: '00D000000000002',
    }),
  ).toBe(false);
  expect(isSelectionCurrent(stored, { ...stored, userId: 'owner-b' })).toBe(
    false,
  );
  expect(isSelectionCurrent(stored, { ...stored, scope: '' })).toBe(false);
});

it('merges page selections within the limit without changing the caller limit', () => {
  const ids = ['a', 'b'];
  expect(mergeSelectionIds(ids, ['b', 'c', 'd'], 3)).toEqual(['a', 'b', 'c']);
  expect(
    mergeSelectionIds(
      [],
      Array.from({ length: 250 }, (_, i) => `${i}`),
      50,
    ),
  ).toHaveLength(50);
  expect(
    mergeSelectionIds(
      [],
      Array.from({ length: 250 }, (_, i) => `${i}`),
      200,
    ),
  ).toHaveLength(200);
  expect(
    mergeSelectionIds(
      [],
      Array.from({ length: 2100 }, (_, i) => `${i}`),
      2000,
    ),
  ).toHaveLength(2000);
});

it('uses canonical Salesforce ID keys only where a flow requests them', () => {
  expect(salesforceRecordIdKey(lead18)).toBe(lead15);
  expect(toggleSelectionId([lead15], lead18)).toEqual([lead15, lead18]);
  expect(toggleSelectionId([lead15], lead18, salesforceRecordIdKey)).toEqual(
    [],
  );
  expect(
    mergeSelectionIds([lead15], [lead18], 2, salesforceRecordIdKey, 'replace'),
  ).toEqual([lead18]);
});
