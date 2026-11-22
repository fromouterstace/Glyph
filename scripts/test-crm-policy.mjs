import test from 'node:test';
import assert from 'node:assert/strict';
import {
  automaticCrmStage,
  opportunityStages,
} from '../artifacts/api-server/src/lib/crm-policy.ts';

test('CRM automatic priority preserves the user exact terminology', () => {
  const empty = { sent: 0, opens: 0, clicks: 0, replies: 0, booked: 0 };
  for (const [evidence, expected] of [
    [empty, null],
    [{ ...empty, opens: 2, clicks: 3 }, null],
    [{ ...empty, sent: 1 }, 'GTM Lead'],
    [{ ...empty, sent: 1, opens: 1 }, 'GTM Qualified Lead'],
    [{ ...empty, sent: 1, clicks: 1 }, 'GTM Qualified Lead'],
    [{ ...empty, sent: 1, replies: 1, opens: 5 }, 'Sales Lead'],
    [{ ...empty, booked: 1 }, 'Sales Qualified Lead'],
    [{ ...empty, replies: 1, booked: 1 }, 'Sales Qualified Lead'],
  ])
    assert.equal(automaticCrmStage(evidence), expected);
});

test('only exact opportunity terms enter Opportunities; marketing aliases stay distinct', () => {
  for (const stage of [
    'Sales Opportunity',
    'Sales Qualified Opportunity',
    'Closed Opportunity',
    'Sales Opportunity Nurture',
    'Sales Opportunity Ghost',
    'Marketing Qualified Opportunity',
    'Marketing Opportunity',
  ])
    assert.ok(opportunityStages.has(stage));
  for (const stage of [
    'Sales Qualified Lead',
    'GTM Nurture',
    'Marketing Qualified Lead',
    'Marketing Lead',
  ])
    assert.equal(opportunityStages.has(stage), false);
});
