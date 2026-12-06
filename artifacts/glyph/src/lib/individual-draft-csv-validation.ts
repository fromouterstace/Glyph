type CsvRow = Record<string, string>;
type CopyColumns = readonly (readonly [string, string])[];

function copyProblems(row: CsvRow, columns: CopyColumns) {
  const issues: string[] = [];
  for (const [subject, body] of columns) {
    if (!row[subject]?.trim()) issues.push(`${subject} is required`);
    else if (row[subject].length > 998 || /[\r\n\p{Cc}]/u.test(row[subject]))
      issues.push(
        `${subject} must be at most 998 characters without line breaks or control characters`,
      );
    if (!row[body]?.trim()) issues.push(`${body} is required`);
    else if (
      row[body].length > 20000 ||
      /\p{Cc}/u.test(row[body].replace(/[\t\r\n]/g, ''))
    )
      issues.push(
        `${body} must be at most 20,000 characters without unsupported control characters`,
      );
  }
  return issues;
}

function delayProblems(row: CsvRow) {
  const issues: string[] = [];
  for (const name of [
    'Email1_DelayDays',
    'Email2_DelayDays',
    'Email3_DelayDays',
  ]) {
    if (!row[name]?.trim()) continue;
    const days = Number(row[name]);
    if (!Number.isInteger(days) || days < 0 || days > 365)
      issues.push(`${name} must be a whole number from 0 to 365`);
  }
  return issues;
}

function identityProblems(
  row: CsvRow,
  seen: Map<string, number>,
  csvRow: number,
) {
  const id = row.SalesforceLeadId.trim();
  if (!/^00Q[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?$/.test(id))
    return [
      'SalesforceLeadId is missing or invalid; use a 15- or 18-character Salesforce Lead ID starting with 00Q',
    ];
  const key = id.slice(0, 15);
  const earlier = seen.get(key);
  if (earlier !== undefined)
    return [`SalesforceLeadId duplicates CSV row ${earlier}`];
  seen.set(key, csvRow);
  return [];
}

export function csvDraftRowIssues(rows: CsvRow[], columns: CopyColumns) {
  const seen = new Map<string, number>();
  const issues: string[] = [];
  rows.forEach((row, index) => {
    const csvRow = index + 2;
    const problems = [
      ...identityProblems(row, seen, csvRow),
      ...copyProblems(row, columns),
      ...delayProblems(row),
    ];
    if (
      row.Do_Not_Send_Reason?.trim() ||
      row.Research_Status?.trim().toLowerCase() === 'needs_review'
    )
      problems.push('remove this flagged or do-not-send Lead before importing');
    issues.push(...problems.map((problem) => `CSV row ${csvRow}: ${problem}.`));
  });
  return issues;
}

export function assertCsvDraftRows(rows: CsvRow[], columns: CopyColumns) {
  const issues = csvDraftRowIssues(rows, columns);
  if (issues.length) {
    const remaining =
      issues.length > 20 ? ` ${issues.length - 20} more issue(s) remain.` : '';
    throw new Error(
      `${issues.slice(0, 20).join(' ')}${remaining} No drafts were imported.`,
    );
  }
}
