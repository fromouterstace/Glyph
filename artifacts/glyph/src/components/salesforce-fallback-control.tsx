import {
  useListSalesforceFields,
  getListSalesforceFieldsQueryKey,
  type SalesforceField,
} from '@workspace/api-client-react';
import { errorText } from '@/lib/glyph';
import { fallbackError, type FallbackConfig } from '@/lib/salesforce-fields';

const input =
  'w-full rounded-sm border border-input bg-background px-2 py-1.5 text-xs disabled:opacity-50';

/** Shares the field list cache entry with SalesforceFieldList. */
export function useFallbackFields(userId: string, objectName: string) {
  const params = { objectName };
  const q = useListSalesforceFields(params, {
    query: {
      queryKey: [...getListSalesforceFieldsQueryKey(params), userId],
      enabled: !!objectName,
      retry: false,
      refetchOnWindowFocus: false,
    },
  });
  return {
    fields: q.isError || q.isPending ? null : (q.data?.fields ?? null),
    error: q.isError ? errorText(q.error) : null,
  };
}

const KINDS: { id: FallbackConfig['kind']; label: string }[] = [
  { id: 'none', label: 'None' },
  { id: 'text', label: 'Alternate text' },
  { id: 'field', label: 'Another Salesforce field' },
];

function blank(kind: FallbackConfig['kind']): FallbackConfig {
  if (kind === 'text') return { kind, text: '' };
  if (kind === 'field') return { kind, field: '', suffix: '' };
  return { kind: 'none' };
}

export function SalesforceFallbackControl({
  userId,
  objectName,
  mode,
  value,
  onChange,
  disabled,
}: {
  userId: string;
  objectName: string;
  mode: 'lead' | 'record';
  value: FallbackConfig;
  onChange: (next: FallbackConfig) => void;
  disabled?: boolean;
}) {
  const { fields, error } = useFallbackFields(userId, objectName);
  const problem = fallbackError(value, '', fields);
  return (
    <fieldset
      disabled={disabled}
      className="space-y-2 border border-dashed border-border p-2.5"
      data-testid="fieldset-field-fallback"
    >
      <legend className="px-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
        If the field is blank
      </legend>
      <div
        role="radiogroup"
        aria-label="Fallback"
        className="flex flex-wrap gap-1"
      >
        {KINDS.map((k) => (
          <button
            key={k.id}
            type="button"
            role="radio"
            aria-checked={value.kind === k.id}
            data-testid={`button-fallback-${k.id}`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => value.kind !== k.id && onChange(blank(k.id))}
            className={`rounded-sm border px-2 py-1 text-[11px] font-medium ${value.kind === k.id ? 'border-foreground bg-foreground text-background' : 'border-border hover:border-foreground/40'}`}
          >
            {k.label}
          </button>
        ))}
      </div>
      <FallbackInputs
        value={value}
        onChange={onChange}
        fields={fields}
        fieldsError={error}
      />
      {problem && value.kind !== 'none' && (
        <p
          role="alert"
          data-testid="text-fallback-error"
          className="text-[11px] text-destructive"
        >
          {problem}
        </p>
      )}
      <FallbackHelp
        mode={mode}
        objectName={objectName}
        fields={fields}
        onExample={onChange}
      />
    </fieldset>
  );
}

function FallbackInputs({
  value,
  onChange,
  fields,
  fieldsError,
}: {
  value: FallbackConfig;
  onChange: (next: FallbackConfig) => void;
  fields: SalesforceField[] | null;
  fieldsError: string | null;
}) {
  if (value.kind === 'text')
    return (
      <input
        aria-label="Alternate text"
        data-testid="input-fallback-text"
        value={value.text}
        maxLength={200}
        placeholder="For example: there"
        onChange={(e) => onChange({ kind: 'text', text: e.target.value })}
        className={input}
      />
    );
  if (value.kind !== 'field') return null;
  if (fieldsError)
    return (
      <p role="alert" className="text-[11px] text-destructive">
        Could not load fallback fields: {fieldsError}
      </p>
    );
  return (
    <div className="grid gap-1.5 sm:grid-cols-[1fr_8rem]">
      <select
        aria-label="Fallback field"
        data-testid="select-fallback-field"
        value={value.field}
        onChange={(e) => onChange({ ...value, field: e.target.value })}
        className={input}
      >
        <option value="">Choose fallback field</option>
        {(fields ?? []).map((f) => (
          <option key={f.name} value={f.name}>
            {f.label} ({f.name})
          </option>
        ))}
      </select>
      <input
        aria-label="Suffix"
        data-testid="input-fallback-suffix"
        value={value.suffix}
        maxLength={100}
        placeholder='Suffix, e.g. " Team"'
        onChange={(e) => onChange({ ...value, suffix: e.target.value })}
        className={input}
      />
    </div>
  );
}

function FallbackHelp({
  mode,
  objectName,
  fields,
  onExample,
}: {
  mode: 'lead' | 'record';
  objectName: string;
  fields: SalesforceField[] | null;
  onExample: (next: FallbackConfig) => void;
}) {
  const canExample =
    !!fields?.some((f) => f.name === 'Company') &&
    !!fields?.some((f) => f.name === 'FirstName');
  return (
    <div className="space-y-1 text-[11px] leading-relaxed text-muted-foreground">
      <p>
        Blank means empty or only spaces; 0 and false are real values. The
        suffix is added only after a fallback field value, never alone. If the
        fallback is blank too,{' '}
        {mode === 'lead'
          ? "that Lead's enrollment is blocked."
          : 'nothing is inserted.'}
      </p>
      <p>
        Example: choose Another Salesforce field, pick Company, type a suffix of{' '}
        <code>{' Team'}</code> (with the leading space), then click First Name.{' '}
        {mode === 'lead' ? 'Inserts' : 'Equivalent to'}{' '}
        <code>{`{{${objectName}.FirstName ?? ${objectName}.Company + " Team"}}`}</code>
        .
      </p>
      {canExample && (
        <button
          type="button"
          className="underline"
          data-testid="button-fallback-example"
          onClick={() =>
            onExample({ kind: 'field', field: 'Company', suffix: ' Team' })
          }
        >
          Use Company + " Team" as the fallback
        </button>
      )}
    </div>
  );
}
