import { parse } from 'csv-parse/sync';
import type { z } from 'zod';
import type { ImportCrmLeadsResponse } from '@workspace/api-zod';
import {
  LeadInputError,
  normalizeLead,
  type LeadInput,
} from './crm-lead-validation';

export type LeadImportResult = z.infer<typeof ImportCrmLeadsResponse>;
export type LeadImportRow = LeadImportResult['rows'][number];

const columns = new Map<string, keyof LeadInput>([
  ['email', 'email'],
  ['emailaddress', 'email'],
  ['firstname', 'firstName'],
  ['lastname', 'lastName'],
  ['stage', 'stage'],
  ['notes', 'notes'],
]);

function headers(cells: string[]) {
  const result = cells.map((cell) =>
    columns.get(
      cell
        .trim()
        .toLowerCase()
        .replace(/[\s_-]+/g, ''),
    ),
  );
  if (result.some((key) => !key) || new Set(result).size !== result.length)
    throw new LeadInputError(
      400,
      'Use unique CSV columns: email, firstName, lastName, stage, notes. Unknown columns are not imported.',
    );
  if (!result.includes('email'))
    throw new LeadInputError(400, 'The CSV must include an email column.');
  return result as (keyof LeadInput)[];
}

function parseRow(
  keys: (keyof LeadInput)[],
  cells: string[],
  row: number,
): LeadImportRow {
  const raw = {
    firstName: '',
    lastName: '',
    email: '',
    stage: null,
    notes: '',
  };
  const input = {
    ...raw,
    ...Object.fromEntries(keys.map((key, i) => [key, cells[i]])),
  };
  if (input.stage === '' || input.stage === 'Automatic') input.stage = null;
  try {
    if (cells.length !== keys.length)
      throw new LeadInputError(
        400,
        'The number of cells does not match the header.',
      );
    return { row, ...normalizeLead(input), status: 'ready', error: null };
  } catch (error) {
    if (!(error instanceof LeadInputError)) throw error;
    // Even invalid stages must not violate the typed response contract.
    return {
      row,
      ...raw,
      firstName: input.firstName,
      lastName: input.lastName,
      email: input.email,
      status: 'invalid',
      error: error.message,
    };
  }
}

export function parseLeadCsv(csv: string): LeadImportRow[] {
  if (Buffer.byteLength(csv, 'utf8') > 200000)
    throw new LeadInputError(
      400,
      'Choose a UTF-8 CSV file no larger than 200,000 bytes.',
    );
  let records: string[][];
  try {
    records = parse(csv, {
      bom: true,
      skip_empty_lines: true,
      max_record_size: 20000,
    });
  } catch {
    throw new LeadInputError(
      400,
      'The CSV could not be parsed. Check quoted fields, delimiters and record sizes.',
    );
  }
  if (records.length < 2 || records.length > 501)
    throw new LeadInputError(
      400,
      'Include 1–500 lead records below the CSV header.',
    );
  const keys = headers(records[0]);
  return records.slice(1).map((cells, i) => parseRow(keys, cells, i + 2));
}

export function leadImportResult(
  rows: LeadImportRow[],
  committed: boolean,
): LeadImportResult {
  const count = (status: LeadImportRow['status']) =>
    rows.filter((row) => row.status === status).length;
  return {
    rows,
    committed,
    created: count('created'),
    duplicates: count('duplicate'),
    invalid: count('invalid'),
    ready: count('ready'),
  };
}
