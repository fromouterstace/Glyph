import { expect, it } from 'vitest';
import {
  assertCsvRepairOrganization,
  applyCsvRepairs,
  csvRepairLookupRows,
  csvRepairRecords,
  csvRepairSuggestions,
  scanCsvForRepair,
} from '@/lib/csv-repair';
import {
  repairCsv,
  repairLead,
  repairResponse,
  originalBody,
} from './helpers/csv-repair-fixture';

it('scans known headers without mutating any copy or inventing Lead IDs', () => {
  const scan = scanCsvForRepair(repairCsv('', true));
  expect(scan.proposals).toHaveLength(7);
  expect(scan.rows).toHaveLength(1);
  expect(scan.rows[0][0]).toBe('');
  expect(csvRepairRecords(scan)[0].Email1_Body).toBe(originalBody);
  expect(csvRepairLookupRows(scan)).toEqual([
    { row: 2, leadId: '', email: 'person@example.invalid' },
  ]);
});
it('only applies accepted fixes and preserves multiline copy and extra metadata', () => {
  const original = repairCsv('', true);
  const scan = scanCsvForRepair(original);
  const proposals = csvRepairSuggestions(scan, repairResponse());
  const headersOnly = applyCsvRepairs(
    scan,
    proposals.filter((proposal) => proposal.kind === 'header'),
  );
  expect(
    csvRepairRecords(scanCsvForRepair(headersOnly))[0].SalesforceLeadId,
  ).toBe('');
  const repaired = scanCsvForRepair(applyCsvRepairs(scan, proposals));
  expect(repaired.issues).toEqual([]);
  expect(csvRepairRecords(repaired)[0]).toMatchObject({
    SalesforceLeadId: repairLead,
    Email1_Body: originalBody,
    'POC email': 'person@example.invalid',
  });
  expect(scan.rows[0][0]).toBe('');
});
it('does not propose IDs for ambiguous, ineligible or unresolved findings', () => {
  const scan = scanCsvForRepair(repairCsv());
  for (const status of [
    'ambiguous',
    'ineligible',
    'unresolved',
    'conflict',
  ] as const) {
    const review = repairResponse();
    expect(
      csvRepairSuggestions(scan, {
        ...review,
        findings: [{ ...review.findings[0], status, proposedLeadId: null }],
      }),
    ).toEqual([]);
  }
});
it('never drops duplicate recipients and reports all row problems', () => {
  const valid = repairCsv(repairLead);
  const scan = scanCsvForRepair(
    `${valid}\r\n${valid.split('\r\n').slice(1).join('\r\n')}`,
  );
  expect(scan.rows).toHaveLength(2);
  expect(scan.issues.join(' ')).toContain('duplicates CSV row 2');
});
it('rejects duplicate canonical aliases and malformed CSV instead of guessing', () => {
  expect(() => scanCsvForRepair('Lead ID,SalesforceLeadId\n,')).toThrow(
    'Duplicate CSV columns',
  );
  expect(() =>
    scanCsvForRepair('SalesforceLeadId,Email1_Subject\n"unterminated'),
  ).toThrow();
});
it('does not truncate an overlong email into a different exact match', () => {
  const scan = scanCsvForRepair(
    repairCsv().replace(
      'person@example.invalid',
      'a'.repeat(255) + '@example.invalid',
    ),
  );
  expect(csvRepairLookupRows(scan)[0].email).toBe('');
});
it('does not request identifier repairs for locally flagged rows', () => {
  const scan = scanCsvForRepair(
    'SalesforceLeadId,Do_Not_Send_Reason,POC email\n,Do not contact,person@example.invalid',
  );
  expect(csvRepairLookupRows(scan)).toEqual([]);
});
it('rejects a declared foreign organization before Lead lookups', () => {
  const scan = scanCsvForRepair(
    'SalesforceLeadId,SalesforceOrganizationId,POC email\n,00D000000000002AAA,person@example.invalid',
  );
  expect(() => assertCsvRepairOrganization(scan, '00Diw000004VvfeAAA')).toThrow(
    'different Salesforce organization',
  );
});
