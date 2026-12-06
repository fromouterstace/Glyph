import { parse } from 'csv-parse/browser/esm/sync';
import { parseDraftImport } from './individual-draft-import';
import { assertCsvDraftRows } from './individual-draft-csv-validation';

type CsvRow = Record<string, string>;
const COPY_COLUMNS = [
  ['Email1_Subject', 'Email1_Body'],
  ['Email2_Subject', 'Email2_Body'],
  ['Email3_Breakup_Subject', 'Email3_Breakup_Body'],
] as const;
// Relative waits: first email on day 1, then day 3, then day 7.
const DEFAULT_DELAY_DAYS = [0, 2, 4] as const;

function csvRows(raw: string): CsvRow[] {
  let rows: CsvRow[];
  try {
    rows = parse(raw, {
      bom: true,
      columns: (headers: string[]) => {
        const names = headers.map((h) => h.trim());
        const required = ['SalesforceLeadId', ...COPY_COLUMNS.flat()];
        if (
          new Set(names).size !== names.length ||
          required.some((name) => !names.includes(name))
        )
          throw new Error();
        return names;
      },
      skip_empty_lines: true,
      max_record_size: 1_000_000,
    }) as CsvRow[];
  } catch {
    throw new Error(
      'Invalid CSV. Include SalesforceLeadId and all three email subject/body column pairs, with correctly quoted multiline cells.',
    );
  }
  if (!rows.length || rows.length > 200)
    throw new Error('The CSV must contain 1–200 leads.');
  assertCsvDraftRows(rows, COPY_COLUMNS);
  return rows;
}

function oneValue(rows: CsvRow[], key: string) {
  const values = new Set(rows.map((row) => row[key]?.trim()).filter(Boolean));
  if (values.size > 1)
    throw new Error(`All CSV rows must use the same ${key}.`);
  return [...values][0];
}

function research(row: CsvRow) {
  const sources = (row.Source_URLs ?? '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  const summary =
    row.Research_Summary ??
    [
      row.Buying_Signals,
      row.Frevana_Angle && `Creative angle: ${row.Frevana_Angle}`,
      row.Research_Limitations && `Limitations: ${row.Research_Limitations}`,
      ...sources
        .filter((url) => url.startsWith('http://'))
        .map((url) => `Additional reference (HTTP only): ${url}`),
    ]
      .filter(Boolean)
      .join('\n\n');
  return {
    researchSummary: summary,
    researchSources: [
      ...new Set(sources.filter((url) => !url.startsWith('http://'))),
    ],
  };
}

async function batchKey(organizationId: string, rows: CsvRow[]) {
  // Stable across file names, row ordering, CSV quoting and copy edits.
  // Edited copy conflicts with the original batch rather than making duplicates.
  const identity = JSON.stringify([
    'glyph-individual-csv-v1',
    organizationId,
    rows.map((r) => r.SalesforceLeadId.trim().slice(0, 15)).sort(),
  ]);
  const bytes = new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(identity)),
  );
  bytes[6] = (bytes[6] & 15) | 80;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = [...bytes.slice(0, 16)]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export async function parseDraftCsv(
  raw: string,
  getOrganizationId: () => Promise<string>,
) {
  const rows = csvRows(raw);
  const organizationId =
    oneValue(rows, 'SalesforceOrganizationId') ?? (await getOrganizationId());
  const externalId =
    oneValue(rows, 'BatchExternalId') ?? (await batchKey(organizationId, rows));
  return parseDraftImport(
    JSON.stringify({
      format: 'glyph-individual-drafts-v1',
      organizationId,
      externalId,
      drafts: rows.map((row) => ({
        leadId: row.SalesforceLeadId.trim(),
        ...research(row),
        steps: COPY_COLUMNS.map(([subject, body], index) => ({
          subject: row[subject],
          body: row[body],
          delayDays: row[`Email${index + 1}_DelayDays`]?.trim()
            ? Number(row[`Email${index + 1}_DelayDays`])
            : DEFAULT_DELAY_DAYS[index],
        })),
      })),
    }),
    'CSV validation failed. Check SalesforceOrganizationId, BatchExternalId, research summaries (up to 4,000 characters), and Source_URLs (up to 10 valid HTTPS URLs per Lead). No drafts were imported.',
  );
}
