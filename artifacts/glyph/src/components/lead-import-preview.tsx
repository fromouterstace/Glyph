import type { CrmLeadImportResult } from '@workspace/api-client-react';

const TONE: Record<string, string> = {
  ready: 'text-foreground',
  created: 'text-[hsl(176_45%_28%)]',
  duplicate: 'text-muted-foreground',
  invalid: 'text-destructive',
};

export function LeadImportSummary({ r }: { r: CrmLeadImportResult }) {
  const text = r.committed
    ? `Imported ${r.created} new lead${r.created === 1 ? '' : 's'}. Skipped ${r.duplicates} duplicate${r.duplicates === 1 ? '' : 's'}; existing records were not changed.`
    : `${r.ready} ready, ${r.duplicates} duplicate (will be skipped), ${r.invalid} invalid.`;
  return (
    <p
      role="status"
      data-testid="text-import-summary"
      className={`font-mono text-[11px] ${r.committed ? 'text-[hsl(176_45%_28%)]' : ''}`}
    >
      {text}
      {!r.committed &&
        r.invalid > 0 &&
        ' Fix invalid rows in the file and choose it again; nothing is imported while any row is invalid.'}
    </p>
  );
}

export function LeadImportTable({ r }: { r: CrmLeadImportResult }) {
  return (
    <div
      className="max-h-72 min-w-0 max-w-full overflow-auto border border-border"
      tabIndex={0}
      role="region"
      aria-label="Import rows"
      data-testid="table-import-rows"
    >
      <table className="w-full min-w-[560px] text-left text-xs">
        <caption className="sr-only">CSV rows and their import status</caption>
        <thead className="sticky top-0 bg-card font-mono text-[10px] uppercase text-muted-foreground">
          <tr>
            <th scope="col" className="px-2 py-1.5">
              Row
            </th>
            <th scope="col" className="px-2 py-1.5">
              Email
            </th>
            <th scope="col" className="px-2 py-1.5">
              Name
            </th>
            <th scope="col" className="px-2 py-1.5">
              Stage
            </th>
            <th scope="col" className="px-2 py-1.5">
              Notes
            </th>
            <th scope="col" className="px-2 py-1.5">
              Status
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {r.rows.map((x) => (
            <tr key={x.row} data-testid={`row-import-${x.row}`}>
              <td className="px-2 py-1.5 font-mono">{x.row}</td>
              <td className="max-w-[14rem] truncate px-2 py-1.5">{x.email}</td>
              <td className="px-2 py-1.5">
                {`${x.firstName} ${x.lastName}`.trim()}
              </td>
              <td className="px-2 py-1.5">{x.stage ?? 'Automatic'}</td>
              <td
                className="max-w-[18rem] px-2 py-1.5"
                data-testid={`text-import-notes-${x.row}`}
              >
                <div className="max-h-20 overflow-y-auto whitespace-pre-wrap break-words">
                  {x.notes || (
                    <span className="text-muted-foreground">None</span>
                  )}
                </div>
              </td>
              <td className={`px-2 py-1.5 ${TONE[x.status]}`}>
                <span className="font-mono uppercase">{x.status}</span>
                {x.error && <span className="block">{x.error}</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
