import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseLeadCsv,
  leadImportResult,
} from '../artifacts/api-server/src/lib/crm-lead-csv.ts';
import {
  LeadInputError,
  normalizeLead,
} from '../artifacts/api-server/src/lib/crm-lead-validation.ts';

const lead = (extra = {}) => ({
  email: ' Person@Example.Invalid ',
  firstName: ' Ada ',
  lastName: ' Example ',
  stage: null,
  notes: '',
  ...extra,
});

test('lead identity is normalized without inventing a stage or dropping notes', () => {
  assert.deepEqual(normalizeLead(lead({ notes: 'first\nsecond' })), {
    email: 'person@example.invalid',
    firstName: 'Ada',
    lastName: 'Example',
    stage: null,
    notes: 'first\nsecond',
  });
  assert.equal(
    normalizeLead(lead({ stage: 'Marketing Lead' })).stage,
    'Marketing Lead',
  );
  assert.equal(
    normalizeLead(lead({ firstName: '', lastName: '' })).firstName,
    '',
  );
});

for (const [label, input] of [
  ['owner spoof', lead({ ownerId: 'other' })],
  ['malformed email', lead({ email: 'not-email' })],
  [
    'multiple email addresses',
    lead({ email: 'x@example.invalid, y@example.invalid' }),
  ],
  ['display name', lead({ email: 'Ada <ada@example.invalid>' })],
  [
    'invalid address suffix',
    lead({ email: 'ada@example.invalid,not-an-address' }),
  ],
  ['empty domain segment', lead({ email: 'ada@example..invalid' })],
  ['comment in address', lead({ email: 'ada(comment)@example.invalid' })],
  ['control in name', lead({ firstName: 'x\u0001' })],
  ['control in email', lead({ email: 'x\u0001@example.invalid' })],
  ['nul notes', lead({ notes: 'unsafe\0' })],
  ['name limit', lead({ lastName: 'x'.repeat(201) })],
  ['notes limit', lead({ notes: 'x'.repeat(10001) })],
  ['unknown stage', lead({ stage: 'Engaged Lead' })],
  ['opportunity stage', lead({ stage: 'Sales Opportunity' })],
  ['closed stage without outcome', lead({ stage: 'Closed Opportunity' })],
])
  test(`lead rejects ${label}`, () =>
    assert.throws(() => normalizeLead(input), LeadInputError));

test('CSV honors BOM, header aliases, quotes, commas, multiline fields and automatic stage', () => {
  const rows = parseLeadCsv(
    '\ufeffE-mail,First Name,last_name,Stage,Notes\r\nADA@EXAMPLE.INVALID,"Ada, A",Example,Automatic,"First ""quoted"" line\r\nsecond"\r\n\r\n',
  );
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0], {
    row: 2,
    firstName: 'Ada, A',
    lastName: 'Example',
    email: 'ada@example.invalid',
    stage: null,
    notes: 'First "quoted" line\r\nsecond',
    status: 'ready',
    error: null,
  });
  assert.equal(parseLeadCsv('email\nsolo@example.invalid')[0].firstName, '');
  assert.equal(
    parseLeadCsv('email,stage\nsolo@example.invalid,')[0].stage,
    null,
  );
});

test('CSV invalid cells are typed row errors, not silently discarded rows', () => {
  const rows = parseLeadCsv(
    'email,stage\nbad,Sales Lead\nok@example.invalid,Unknown',
  );
  assert.ok(rows.every((row) => row.status === 'invalid' && row.error));
  assert.ok(rows.every((row) => row.stage === null));
});

for (const [label, csv] of [
  ['no records', 'email\n'],
  ['empty', ''],
  ['unknown header', 'email,owner_id\nx@example.invalid,other'],
  ['duplicate alias', 'email,E-mail\nx@example.invalid,x@example.invalid'],
  ['missing email header', 'firstName\nAda'],
  ['malformed quotes', 'email,notes\nx@example.invalid,"never closed'],
  ['inconsistent cells', 'email,notes\nx@example.invalid'],
  [
    'too many records',
    `email\n${Array(501).fill('x@example.invalid').join('\n')}`,
  ],
  ['byte limit', `email,notes\nx@example.invalid,${'é'.repeat(100000)}`],
  ['record limit', `email,notes\nx@example.invalid,${'x'.repeat(20001)}`],
])
  test(`CSV rejects ${label}`, () =>
    assert.throws(() => parseLeadCsv(csv), LeadInputError));

test('CSV accepts 500 records and result totals include every status', () => {
  const rows = parseLeadCsv(
    `email\n${Array.from({ length: 500 }, (_, i) => `p${i}@example.invalid`).join('\n')}`,
  );
  assert.equal(rows.length, 500);
  rows[0].status = 'created';
  rows[1].status = 'duplicate';
  rows[2].status = 'invalid';
  const result = leadImportResult(rows, true);
  assert.deepEqual(
    [result.created, result.duplicates, result.invalid, result.ready],
    [1, 1, 1, 497],
  );
  assert.equal(result.committed, true);
});
