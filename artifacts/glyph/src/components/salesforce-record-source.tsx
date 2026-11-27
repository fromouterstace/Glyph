import { useState, type FormEvent } from 'react';
import {
  useListSalesforceObjects,
  getListSalesforceObjectsQueryKey,
  useListSalesforceRecords,
  getListSalesforceRecordsQueryKey,
  type SalesforceObject,
  type SalesforceRecordPage,
} from '@workspace/api-client-react';
import { errorText } from '@/lib/glyph';
import type { RecordSource } from '@/lib/salesforce-fields';
import { FieldSkeleton } from './salesforce-field-list';

const quiet = { retry: false, refetchOnWindowFocus: false } as const;

function ErrorBox({ text, retry }: { text: string; retry: () => void }) {
  return (
    <div
      role="alert"
      data-testid="text-record-source-error"
      className="space-y-1 border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive"
    >
      <p>{text}</p>
      <button type="button" className="underline" onClick={retry}>
        Try again
      </button>
    </div>
  );
}

export function SalesforceObjectSelect({
  userId,
  value,
  onChange,
}: {
  userId: string;
  value: string;
  onChange: (object: SalesforceObject) => void;
}) {
  const objects = useListSalesforceObjects({
    query: {
      queryKey: [...getListSalesforceObjectsQueryKey(), userId],
      ...quiet,
    },
  });
  if (objects.isPending) return <FieldSkeleton />;
  if (objects.isError)
    return (
      <ErrorBox
        text={`Could not load Salesforce objects: ${errorText(objects.error)}`}
        retry={() => void objects.refetch()}
      />
    );
  const list = objects.data.objects;
  return (
    <label className="block text-[11px] font-medium">
      Salesforce object
      <select
        data-testid="select-salesforce-object"
        value={value}
        onChange={(e) => {
          const hit = list.find((o) => o.name === e.target.value);
          if (hit) onChange(hit);
        }}
        className="mt-1 w-full rounded-sm border border-input bg-background px-2 py-1.5 text-xs"
      >
        <option value="">Choose an object ({list.length} readable)</option>
        {list.map((o) => (
          <option key={o.name} value={o.name}>
            {o.label} ({o.name})
          </option>
        ))}
      </select>
    </label>
  );
}

export function SalesforceRecordSearch({
  userId,
  object,
  onPick,
}: {
  userId: string;
  object: SalesforceObject;
  onPick: (source: RecordSource) => void;
}) {
  const [draft, setDraft] = useState('');
  const [trail, setTrail] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const after = trail[trail.length - 1];
  const params = {
    objectName: object.name,
    ...(search ? { search } : {}),
    ...(after ? { after } : {}),
  };
  const records = useListSalesforceRecords(params, {
    query: {
      queryKey: [...getListSalesforceRecordsQueryKey(params), userId],
      ...quiet,
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setSearch(draft.trim().slice(0, 100));
    setTrail([]);
  };
  return (
    <div className="space-y-2">
      <form onSubmit={submit} className="flex gap-1.5">
        <input
          type="search"
          aria-label={`Search ${object.label} records`}
          data-testid="input-record-search"
          value={draft}
          maxLength={100}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={`Search ${object.label} records`}
          className="w-full rounded-sm border border-input bg-background px-2 py-1.5 text-xs"
        />
        <button
          type="submit"
          data-testid="button-record-search"
          className="rounded-sm border border-border px-2.5 text-xs font-medium hover:border-foreground/40"
        >
          Search
        </button>
      </form>
      {records.isPending ? (
        <FieldSkeleton />
      ) : records.isError ? (
        <ErrorBox
          text={`Could not load ${object.label} records: ${errorText(records.error)}`}
          retry={() => void records.refetch()}
        />
      ) : (
        <RecordList
          page={records.data}
          object={object}
          onPick={onPick}
          canBack={trail.length > 0}
          back={() => setTrail((t) => t.slice(0, -1))}
          next={(id) => setTrail((t) => [...t, id])}
        />
      )}
    </div>
  );
}

function RecordList({
  page,
  object,
  onPick,
  canBack,
  back,
  next,
}: {
  page: SalesforceRecordPage;
  object: SalesforceObject;
  onPick: (source: RecordSource) => void;
  canBack: boolean;
  back: () => void;
  next: (after: string) => void;
}) {
  return (
    <div className="space-y-1.5">
      {page.records.length === 0 ? (
        <p className="border border-dashed border-border p-3 text-xs text-muted-foreground">
          No {object.label} records match.
        </p>
      ) : (
        <ul className="max-h-44 divide-y divide-border overflow-y-auto border border-border bg-card">
          {page.records.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                data-testid={`button-pick-record-${r.id}`}
                onClick={() =>
                  onPick({
                    organizationId: page.organizationId,
                    objectName: page.objectName,
                    objectLabel: object.label,
                    recordId: r.id,
                    recordLabel: r.label || r.id,
                  })
                }
                className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left text-xs hover:bg-accent/50"
              >
                <span className="truncate font-medium">{r.label || r.id}</span>
                <span className="font-mono text-[10px] text-muted-foreground">
                  {r.id}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex justify-between text-[11px]">
        <button
          type="button"
          disabled={!canBack}
          onClick={back}
          data-testid="button-records-previous"
          className="underline disabled:no-underline disabled:opacity-40"
        >
          Previous
        </button>
        <button
          type="button"
          disabled={!page.nextAfter}
          onClick={() => page.nextAfter && next(page.nextAfter)}
          data-testid="button-records-next"
          className="underline disabled:no-underline disabled:opacity-40"
        >
          More records
        </button>
      </div>
    </div>
  );
}
