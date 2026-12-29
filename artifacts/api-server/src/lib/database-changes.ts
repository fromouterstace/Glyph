/**
 * Summarizes database changes from the catalog and PostgreSQL's row counters.
 * Only table names, column names and counts are read; never row contents.
 */
export type Query = (
  text: string,
) => Promise<{ rows: Array<Record<string, unknown>> }>;

type Counts = {
  inserted: number;
  updated: number;
  deleted: number;
  live?: number;
};
export type DatabaseSnapshot = {
  columns: Record<string, string>;
  rows: Record<string, Counts>;
};

export async function databaseSnapshot(query: Query) {
  const columns = await query(
    `SELECT table_name, string_agg(column_name || ' ' || data_type, ', ' ORDER BY column_name) AS columns
     FROM information_schema.columns WHERE table_schema = 'public' GROUP BY table_name`,
  );
  const rows = await query(
    `SELECT relname, n_tup_ins, n_tup_upd, n_tup_del, n_live_tup
     FROM pg_stat_user_tables WHERE schemaname = 'public'`,
  );
  const snapshot: DatabaseSnapshot = { columns: {}, rows: {} };
  for (const row of columns.rows)
    snapshot.columns[String(row.table_name)] = String(row.columns);
  for (const row of rows.rows)
    snapshot.rows[String(row.relname)] = {
      inserted: Number(row.n_tup_ins),
      updated: Number(row.n_tup_upd),
      deleted: Number(row.n_tup_del),
      live: Number(row.n_live_tup),
    };
  return snapshot;
}

function schemaLines(before: DatabaseSnapshot, after: DatabaseSnapshot) {
  const names = new Set([
    ...Object.keys(before.columns),
    ...Object.keys(after.columns),
  ]);
  return [...names].sort().flatMap((table) => {
    if (!(table in before.columns)) return [`Table added: ${table}`];
    if (!(table in after.columns)) return [`Table removed: ${table}`];
    return before.columns[table] === after.columns[table]
      ? []
      : [`Columns changed: ${table}`];
  });
}

function rowLines(before: DatabaseSnapshot, after: DatabaseSnapshot) {
  return Object.keys(after.rows)
    .sort()
    .flatMap((table) => {
      const old = before.rows[table];
      const parts = (['inserted', 'updated', 'deleted'] as const).flatMap(
        (kind) => {
          // Counters restart after a statistics reset; skip negative steps.
          const change = after.rows[table][kind] - (old?.[kind] ?? 0);
          return change > 0 ? [`${change} ${kind}`] : [];
        },
      );
      const live = after.rows[table].live;
      return parts.length
        ? [
            `\`public.${table}\`: ${parts.join(', ')}${live === undefined ? '' : ` (live=${live})`}`,
          ]
        : [];
    });
}

export const databaseChanges = (
  before: DatabaseSnapshot,
  after: DatabaseSnapshot,
) => [...schemaLines(before, after), ...rowLines(before, after)];
