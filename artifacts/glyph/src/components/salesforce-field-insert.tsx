import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useUser } from '@clerk/react';
import { Braces, X } from 'lucide-react';
import {
  useGetSystemAccess,
  getGetSystemAccessQueryKey,
  useReadSalesforceRecordFields,
  type SalesforceField,
  type SalesforceObject,
} from '@workspace/api-client-react';
import { errorText } from '@/lib/glyph';
import {
  NO_FALLBACK,
  fallbackError,
  fallbackReadNames,
  fallbackToken,
  resolveFallback,
  type FallbackConfig,
  type FieldTarget,
  type RecordSource,
} from '@/lib/salesforce-fields';
import {
  SalesforceFallbackControl,
  useFallbackFields,
} from './salesforce-fallback-control';
import { FieldSkeleton, SalesforceFieldList } from './salesforce-field-list';
import {
  SalesforceObjectSelect,
  SalesforceRecordSearch,
} from './salesforce-record-source';

export type TargetOption = {
  id: FieldTarget;
  label: string;
  /** Reason the target cannot accept insertions right now. */
  blocked?: string | null;
};

type Common = {
  targets: TargetOption[];
  disabled?: boolean;
  onPendingChange?: (pending: boolean) => void;
  /** Returns an error message when the insertion was refused. */
  onInsert: (target: FieldTarget, text: string) => string | null | void;
};

export type FieldInsertProps = Common &
  (
    | { mode: 'lead' }
    | {
        mode: 'record';
        source: RecordSource | null;
        onSourceChange: (source: RecordSource | null) => void;
      }
  );

/** Insert field button; the metadata panel mounts only once opened. */
export function SalesforceFieldInsert(
  props: FieldInsertProps & { testId?: string },
) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        disabled={props.disabled && !open}
        onClick={() => setOpen((v) => !v)}
        data-testid={props.testId ?? 'button-insert-field'}
        className="inline-flex items-center gap-2 rounded-sm border border-border px-3 py-2 text-xs font-medium hover:border-foreground/40 disabled:opacity-40"
      >
        {open ? <X className="size-4" /> : <Braces className="size-4" />}
        {open ? 'Hide Salesforce fields' : 'Insert field'}
      </button>
      {open && <FieldInsertPanel {...props} />}
    </div>
  );
}

function FieldInsertPanel(props: FieldInsertProps) {
  const { user } = useUser();
  if (!user) return null;
  return <AccessGate key={user.id} userId={user.id} {...props} />;
}

function AccessGate(props: FieldInsertProps & { userId: string }) {
  const access = useGetSystemAccess({
    query: {
      queryKey: [...getGetSystemAccessQueryKey(), props.userId],
      retry: false,
    },
  });
  let body: ReactNode;
  if (access.isPending) body = <FieldSkeleton />;
  else if (access.isError)
    body = (
      <p role="alert" className="text-xs text-destructive">
        Could not check Salesforce access: {errorText(access.error)}{' '}
        <button
          type="button"
          className="underline"
          onClick={() => void access.refetch()}
        >
          Try again
        </button>
      </p>
    );
  else if (!access.data.isSystemAdmin)
    body = (
      <p
        role="alert"
        data-testid="text-field-permission"
        className="text-xs text-destructive"
      >
        Salesforce field insertion is limited to Glyph system admins. Ask an
        admin for access; nothing was read from Salesforce.
      </p>
    );
  else body = <PanelBody {...props} />;
  return (
    <div
      className="rise mt-3 space-y-3 border border-border bg-background/70 p-3"
      data-testid="panel-salesforce-fields"
    >
      {body}
    </div>
  );
}

function PanelBody(props: FieldInsertProps & { userId: string }) {
  const [target, setTarget] = useState<FieldTarget>(
    props.targets.find((t) => !t.blocked)?.id ?? props.targets[0].id,
  );
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(
    null,
  );
  // Fallback settings belong to one object; another object starts at None.
  const [fallback, setFallback] = useState({
    objectName: '',
    config: NO_FALLBACK,
  });
  const fallbackFor = (objectName: string) => ({
    config: fallback.objectName === objectName ? fallback.config : NO_FALLBACK,
    set: (config: FallbackConfig) => setFallback({ objectName, config }),
  });
  const current = props.targets.find((t) => t.id === target);
  const blocked = current?.blocked ?? null;
  const insert = (text: string, label: string) => {
    const refused = props.onInsert(target, text);
    setNotice(
      refused
        ? { ok: false, text: refused }
        : { ok: true, text: `Inserted ${label} into the ${target}.` },
    );
  };
  return (
    <>
      <TargetSwitch
        targets={props.targets}
        value={target}
        onChange={(t) => {
          setTarget(t);
          setNotice(null);
        }}
      />
      {blocked && (
        <p className="text-[11px] text-muted-foreground">{blocked}</p>
      )}
      {props.mode === 'lead' ? (
        <LeadFields
          userId={props.userId}
          disabled={props.disabled || !!blocked}
          fallback={fallbackFor('Lead')}
          onInsert={(token) => insert(token, token)}
          onError={(text) => setNotice({ ok: false, text })}
        />
      ) : (
        <RecordFields
          {...props}
          disabled={props.disabled || !!blocked}
          fallbackFor={fallbackFor}
          onValue={insert}
          onError={(text) => setNotice({ ok: false, text })}
        />
      )}
      {notice && (
        <p
          role={notice.ok ? 'status' : 'alert'}
          data-testid="text-field-insert-notice"
          className={`text-xs ${notice.ok ? 'text-accent-foreground' : 'text-destructive'}`}
        >
          {notice.text}
        </p>
      )}
    </>
  );
}

function TargetSwitch({
  targets,
  value,
  onChange,
}: {
  targets: TargetOption[];
  value: FieldTarget;
  onChange: (t: FieldTarget) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label="Insert into"
      className="flex items-center gap-1"
    >
      <span className="mr-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
        Insert into
      </span>
      {targets.map((t) => (
        <button
          key={t.id}
          type="button"
          role="radio"
          aria-checked={value === t.id}
          data-testid={`button-field-target-${t.id}`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onChange(t.id)}
          className={`rounded-sm border px-2 py-1 text-[11px] font-medium ${value === t.id ? 'border-primary bg-primary text-primary-foreground' : 'border-border hover:border-foreground/40'}`}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

type FallbackState = {
  config: FallbackConfig;
  set: (config: FallbackConfig) => void;
};

function LeadFields({
  userId,
  disabled,
  fallback,
  onInsert,
  onError,
}: {
  userId: string;
  disabled?: boolean;
  fallback: FallbackState;
  onInsert: (token: string) => void;
  onError: (text: string) => void;
}) {
  const { fields } = useFallbackFields(userId, 'Lead');
  const pick = (f: SalesforceField) => {
    const problem = fallbackError(fallback.config, f.name, fields);
    if (problem) onError(`${problem} Nothing was inserted.`);
    else onInsert(fallbackToken('Lead', f.name, fallback.config));
  };
  return (
    <>
      <p className="text-[11px] leading-relaxed text-muted-foreground">
        Inserts a Lead token such as <code>{'{{Lead.Custom__c}}'}</code>. Each
        enrolled Salesforce Lead gets their own value when enrolled. Set what to
        use when the field is blank below; with None, or when the fallback is
        blank too, that Lead's enrollment is blocked.
      </p>
      <SalesforceFallbackControl
        userId={userId}
        objectName="Lead"
        mode="lead"
        value={fallback.config}
        onChange={fallback.set}
        disabled={disabled}
      />
      <SalesforceFieldList
        userId={userId}
        objectName="Lead"
        disabled={disabled}
        onPick={pick}
      />
    </>
  );
}

type RecordFieldProps = Extract<FieldInsertProps, { mode: 'record' }> & {
  userId: string;
  fallbackFor: (objectName: string) => FallbackState;
  onValue: (text: string, label: string) => void;
  onError: (text: string) => void;
};

function useRecordFields(props: RecordFieldProps) {
  const { source, userId, onPendingChange } = props;
  const [object, setObject] = useState<SalesforceObject | null>(
    source ? { name: source.objectName, label: source.objectLabel } : null,
  );
  const read = useReadSalesforceRecordFields();
  const [busy, setBusy] = useState<string | null>(null);
  const generation = useRef<object | null>(null);
  useEffect(() => {
    generation.current = {};
    return () => {
      generation.current = null;
      onPendingChange?.(false);
    };
  }, [
    source?.organizationId,
    source?.objectName,
    source?.recordId,
    onPendingChange,
  ]);
  const fallback = props.fallbackFor(source?.objectName ?? '');
  const { fields } = useFallbackFields(userId, source?.objectName ?? '');
  const pick = async (field: SalesforceField) => {
    if (!source || props.disabled || busy) return;
    // Snapshot the fallback at click; the control is locked while reading.
    const config = fallback.config;
    const problem = fallbackError(config, field.name, fields);
    if (problem) return props.onError(`${problem} Nothing was inserted.`);
    const current = generation.current;
    setBusy(field.name);
    props.onPendingChange?.(true);
    try {
      const res = await read.mutateAsync({
        data: {
          organizationId: source.organizationId,
          objectName: source.objectName,
          recordId: source.recordId,
          fieldNames: fallbackReadNames(field.name, config),
        },
      });
      if (generation.current !== current) return;
      const hit = resolveFallback(res.values, field.name, config);
      reportRecordFieldValue(hit, field, source, config, props);
    } catch (e) {
      if (generation.current === current)
        props.onError(
          `Salesforce could not read ${field.label}: ${errorText(e)}`,
        );
    } finally {
      if (generation.current === current) {
        setBusy(null);
        props.onPendingChange?.(false);
      }
    }
  };
  return { object, setObject, fallback, busy, pick };
}

function emptyRecordFieldMessage(
  fieldLabel: string,
  recordLabel: string,
  config: FallbackConfig,
) {
  return `${fieldLabel} is empty on ${recordLabel}${config.kind === 'none' ? '' : ' and so is the fallback'}. Nothing was inserted.`;
}

function reportRecordFieldValue(
  hit: ReturnType<typeof resolveFallback>,
  field: SalesforceField,
  source: RecordSource,
  config: FallbackConfig,
  props: RecordFieldProps,
) {
  if (hit === null)
    props.onError(
      emptyRecordFieldMessage(field.label, source.recordLabel, config),
    );
  else
    props.onValue(
      hit.text,
      hit.usedFallback ? `the fallback for ${field.label}` : field.label,
    );
}

function RecordFields(props: RecordFieldProps) {
  const { source, onSourceChange, userId } = props;
  const { object, setObject, fallback, busy, pick } = useRecordFields(props);
  return (
    <>
      <p className="text-[11px] leading-relaxed text-muted-foreground">
        Inserts the value from one chosen record as normal, editable draft text.
        Every To, Cc and Bcc recipient sees the same value. Changing the record
        affects future insertions only; earlier text stays as written.
      </p>
      {source ? (
        <ChosenRecord
          source={source}
          disabled={!!busy || props.disabled}
          onChange={() => onSourceChange(null)}
        />
      ) : (
        <>
          <SalesforceObjectSelect
            userId={userId}
            value={object?.name ?? ''}
            onChange={setObject}
          />
          {object && (
            <SalesforceRecordSearch
              key={object.name}
              userId={userId}
              object={object}
              onPick={onSourceChange}
            />
          )}
        </>
      )}
      {source && (
        <SalesforceFallbackControl
          userId={userId}
          objectName={source.objectName}
          mode="record"
          value={fallback.config}
          onChange={fallback.set}
          disabled={props.disabled || !!busy}
        />
      )}
      {source && (
        <SalesforceFieldList
          userId={userId}
          objectName={source.objectName}
          disabled={props.disabled || !!busy}
          busyField={busy}
          onPick={(f) => void pick(f)}
        />
      )}
    </>
  );
}

function ChosenRecord({
  source,
  onChange,
  disabled,
}: {
  source: RecordSource;
  onChange: () => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-2 border border-accent bg-accent/40 px-2.5 py-1.5 text-xs">
      <span className="min-w-0" data-testid="text-chosen-record">
        <span className="font-mono text-[10px] uppercase text-accent-foreground">
          {source.objectLabel}
        </span>{' '}
        <span className="font-medium">{source.recordLabel}</span>
      </span>
      <button
        type="button"
        className="shrink-0 underline"
        data-testid="button-change-record"
        onClick={onChange}
        disabled={disabled}
      >
        Change record
      </button>
    </div>
  );
}
