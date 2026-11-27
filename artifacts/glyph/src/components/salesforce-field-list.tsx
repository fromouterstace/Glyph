import { useState } from 'react';
import { Search } from 'lucide-react';
import {
  useListSalesforceFields,
  getListSalesforceFieldsQueryKey,
  type SalesforceField,
} from '@workspace/api-client-react';
import { errorText } from '@/lib/glyph';
import { filterFields } from '@/lib/salesforce-fields';

export function SalesforceFieldList({
  userId,
  objectName,
  disabled,
  busyField,
  onPick,
}: {
  userId: string;
  objectName: string;
  disabled?: boolean;
  busyField?: string | null;
  onPick: (field: SalesforceField) => void;
}) {
  const [query, setQuery] = useState('');
  const params = { objectName };
  const fields = useListSalesforceFields(params, {
    query: {
      queryKey: [...getListSalesforceFieldsQueryKey(params), userId],
      retry: false,
      refetchOnWindowFocus: false,
    },
  });
  if (fields.isPending) return <FieldSkeleton />;
  if (fields.isError)
    return (
      <div
        role="alert"
        className="space-y-2 border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive"
        data-testid="text-field-list-error"
      >
        <p>
          Could not load {objectName} fields: {errorText(fields.error)}
        </p>
        <button
          type="button"
          className="underline"
          data-testid="button-field-list-retry"
          onClick={() => void fields.refetch()}
        >
          Try again
        </button>
      </div>
    );
  const all = fields.data.fields;
  const shown = filterFields(all, query);
  return (
    <div className="space-y-2">
      <label className="flex items-center gap-2 border border-input bg-background px-2 py-1.5">
        <Search className="size-3.5 text-muted-foreground" />
        <input
          type="search"
          aria-label={`Search ${objectName} fields`}
          data-testid="input-field-search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by label or API name"
          className="w-full bg-transparent text-xs outline-none"
        />
        <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
          {shown.length}/{all.length}
        </span>
      </label>
      {shown.length === 0 ? (
        <p className="border border-dashed border-border p-3 text-xs text-muted-foreground">
          {all.length
            ? `No ${objectName} field matches "${query}".`
            : `Salesforce returned no readable ${objectName} fields for your user.`}
        </p>
      ) : (
        <ul
          className="max-h-56 divide-y divide-border overflow-y-auto border border-border bg-card"
          data-testid="list-salesforce-fields"
        >
          {shown.map((f) => (
            <FieldRow
              key={f.name}
              field={f}
              disabled={disabled || !!busyField}
              busy={busyField === f.name}
              onPick={onPick}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function FieldRow({
  field,
  disabled,
  busy,
  onPick,
}: {
  field: SalesforceField;
  disabled?: boolean;
  busy: boolean;
  onPick: (field: SalesforceField) => void;
}) {
  return (
    <li>
      <button
        type="button"
        disabled={disabled}
        data-testid={`button-insert-field-${field.name}`}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => onPick(field)}
        className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-xs hover:bg-accent/50 disabled:opacity-50"
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{field.label}</span>
          <span className="block truncate font-mono text-[10px] text-muted-foreground">
            {field.name} · {field.type}
          </span>
        </span>
        {field.custom && (
          <span className="rounded-sm bg-accent px-1.5 py-0.5 font-mono text-[9px] uppercase text-accent-foreground">
            custom
          </span>
        )}
        <span className="font-mono text-[10px] text-primary">
          {busy ? 'reading' : 'insert'}
        </span>
      </button>
    </li>
  );
}

export function FieldSkeleton() {
  return (
    <div className="space-y-1.5" data-testid="status-fields-loading">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="h-7 animate-pulse rounded-sm bg-muted" />
      ))}
    </div>
  );
}
