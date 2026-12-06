import { parse } from 'csv-parse/browser/esm/sync';
import type { SalesforceCsvRepairReview } from '@workspace/api-client-react';
import { csvDraftRowIssues } from './individual-draft-csv-validation';

export type CsvRepairProposal = {
  id: string;
  row: number;
  column: string;
  from: string;
  to: string;
  reason: string;
  kind: 'header' | 'cell';
};
export type CsvRepairScan = {
  headers: string[];
  rows: string[][];
  issues: string[];
  proposals: CsvRepairProposal[];
};
export const CSV_COPY_COLUMNS = [
  ['Email1_Subject', 'Email1_Body'],
  ['Email2_Subject', 'Email2_Body'],
  ['Email3_Breakup_Subject', 'Email3_Breakup_Body'],
] as const;
const aliases: Record<string, string> = {
  'Lead ID': 'SalesforceLeadId',
  'Email 1 (day 1) subject': 'Email1_Subject',
  'Email 1 body': 'Email1_Body',
  'Email 2 (day 4) subject': 'Email2_Subject',
  'Email 2 body': 'Email2_Body',
  'Email 3 (day 9) subject': 'Email3_Breakup_Subject',
  'Email 3 body': 'Email3_Breakup_Body',
};
const canonical = (header: string) => aliases[header.trim()] ?? header.trim();

export function csvRepairRecords(
  scan: Pick<CsvRepairScan, 'headers' | 'rows'>,
) {
  return scan.rows.map((row) =>
    Object.fromEntries(
      scan.headers.map((header, index) => [
        canonical(header),
        row[index] ?? '',
      ]),
    ),
  );
}

export function scanCsvForRepair(raw: string): CsvRepairScan {
  const table = parse(raw, {
    bom: true,
    skip_empty_lines: true,
    max_record_size: 1_000_000,
  }) as string[][];
  const [headers, ...rows] = table;
  if (
    !headers?.length ||
    headers.length > 200 ||
    !rows.length ||
    rows.length > 200
  )
    throw new Error(
      'Choose a CSV with headers and 1–200 Lead rows, with at most 200 columns.',
    );
  const names = headers.map(canonical);
  if (new Set(names).size !== names.length)
    throw new Error(
      'Duplicate CSV columns cannot be repaired automatically. Keep one column for each required field.',
    );
  const issues: string[] = [];
  for (const required of ['SalesforceLeadId', ...CSV_COPY_COLUMNS.flat()])
    if (!names.includes(required))
      issues.push(`Missing CSV column: ${required}. Add it before ingestion.`);
  const scan: CsvRepairScan = { headers, rows, issues, proposals: [] };
  headers.forEach((header, index) => {
    if (canonical(header) !== header)
      scan.proposals.push({
        id: `header-${index}`,
        row: 1,
        column: header,
        from: header,
        to: canonical(header),
        reason:
          'Rename this known CSV header to the importer field name. Cell contents stay unchanged.',
        kind: 'header',
      });
  });
  if (!issues.length) {
    issues.push(...csvDraftRowIssues(csvRepairRecords(scan), CSV_COPY_COLUMNS));
  }
  if (scan.proposals.length)
    issues.push(
      'Review and approve the proposed header names before ingestion.',
    );
  return scan;
}

export function csvRepairLookupRows(scan: CsvRepairScan) {
  return csvRepairRecords(scan).flatMap((row, index) => {
    if (
      row.Do_Not_Send_Reason?.trim() ||
      row.Research_Status?.trim().toLowerCase() === 'needs_review'
    )
      return [];
    const leadId = row.SalesforceLeadId?.trim() ?? '';
    if (/^00Q[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?$/.test(leadId)) return [];
    const email = (row.Email ?? row['POC email'] ?? row.email ?? '').trim();
    return [
      {
        row: index + 2,
        leadId: leadId.slice(0, 100),
        email: email.length <= 254 ? email : '',
      },
    ];
  });
}

export function assertCsvRepairOrganization(
  scan: CsvRepairScan,
  organizationId: string,
) {
  const declarations = csvRepairRecords(scan)
    .map((row) => row.SalesforceOrganizationId?.trim())
    .filter(Boolean);
  if (
    declarations.some((id) => id?.slice(0, 15) !== organizationId.slice(0, 15))
  )
    throw new Error(
      'The CSV declares a different Salesforce organization. Review it manually before any Lead lookup.',
    );
}

export function csvRepairSuggestions(
  scan: CsvRepairScan,
  review: SalesforceCsvRepairReview | null,
) {
  const records = csvRepairRecords(scan);
  const cells = (review?.findings ?? []).flatMap(
    (finding): CsvRepairProposal[] =>
      finding.status === 'proposed' && finding.proposedLeadId
        ? [
            {
              id: `lead-${finding.row}`,
              row: finding.row,
              column: 'SalesforceLeadId',
              from: records[finding.row - 2]?.SalesforceLeadId ?? '',
              to: finding.proposedLeadId,
              reason: finding.message,
              kind: 'cell',
            },
          ]
        : [],
  );
  return [...scan.proposals, ...cells];
}

export function applyCsvRepairs(
  scan: CsvRepairScan,
  proposals: CsvRepairProposal[],
) {
  const headers = [...scan.headers];
  const rows = scan.rows.map((row) => [...row]);
  for (const proposal of proposals.filter((item) => item.kind === 'header')) {
    const index = headers.indexOf(proposal.from);
    if (index < 0)
      throw new Error(
        'The CSV changed. Scan it again before applying repairs.',
      );
    headers[index] = proposal.to;
  }
  for (const proposal of proposals.filter((item) => item.kind === 'cell')) {
    const index = headers.findIndex(
      (header) => canonical(header) === proposal.column,
    );
    const row = rows[proposal.row - 2];
    if (index < 0 || !row || row[index] !== proposal.from)
      throw new Error(
        'The CSV changed. Scan it again before applying repairs.',
      );
    row[index] = proposal.to;
  }
  const quote = (cell: string) => `"${cell.replaceAll('"', '""')}"`;
  return (
    '\uFEFF' +
    [headers, ...rows].map((row) => row.map(quote).join(',')).join('\r\n') +
    '\r\n'
  );
}
