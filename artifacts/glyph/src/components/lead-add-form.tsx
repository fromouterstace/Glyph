import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useCreateCrmLead, type CrmStage } from '@workspace/api-client-react';
import { errorText } from '@/lib/glyph';
import { useToast } from '@/hooks/use-toast';
import { STAGE_INFO, sectionStages } from '@/lib/crm';
import {
  EMPTY_LEAD,
  invalidateLeadQueries,
  leadError,
  leadInput,
  type LeadDraft,
} from '@/lib/lead-import';

const field =
  'rounded-sm border border-input bg-background px-2 py-1.5 text-sm font-normal';

function TextField({
  label,
  id,
  value,
  max,
  type = 'text',
  onChange,
}: {
  label: string;
  id: string;
  value: string;
  max: number;
  type?: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="flex flex-col gap-1 text-xs font-medium">
      {label}
      <input
        type={type}
        value={value}
        maxLength={max}
        data-testid={`input-lead-${id}`}
        onChange={(e) => onChange(e.target.value)}
        className={field}
      />
    </label>
  );
}

export function LeadAddForm({
  onDone,
  onCancel,
  onBusyChange,
}: {
  onDone: () => void;
  onCancel: () => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const qc = useQueryClient();
  const create = useCreateCrmLead();
  const { toast } = useToast();
  const pending = create.isPending;
  // onBusyChange is a stable state setter from LeadActions.
  useEffect(() => onBusyChange(pending), [pending, onBusyChange]);
  useEffect(() => () => onBusyChange(false), [onBusyChange]);
  const [d, setD] = useState<LeadDraft>(EMPTY_LEAD);
  const [touched, setTouched] = useState(false);
  const invalid = leadError(d);
  const set = (p: Partial<LeadDraft>) => setD({ ...d, ...p });

  function submit() {
    setTouched(true);
    if (invalid || create.isPending) return;
    create.mutate(
      { data: leadInput(d) },
      {
        onSuccess: () => {
          invalidateLeadQueries(qc);
          toast({
            title: 'Lead added',
            description: `${d.email.trim()} is now a contact. No email was sent.`,
          });
          onDone();
        },
      },
    );
  }

  return (
    <form
      aria-label="Add lead"
      data-testid="form-lead-add"
      className="grid gap-3 border-b border-border bg-secondary/30 p-4 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <TextField
        label="First name"
        id="first"
        value={d.firstName}
        max={200}
        onChange={(v) => set({ firstName: v })}
      />
      <TextField
        label="Last name"
        id="last"
        value={d.lastName}
        max={200}
        onChange={(v) => set({ lastName: v })}
      />
      <TextField
        label="Email (required)"
        id="email"
        type="email"
        value={d.email}
        max={254}
        onChange={(v) => set({ email: v })}
      />
      <label className="flex flex-col gap-1 text-xs font-medium">
        Stage
        <select
          data-testid="select-lead-stage"
          value={d.stage ?? ''}
          onChange={(e) =>
            set({ stage: (e.target.value || null) as CrmStage | null })
          }
          className={field}
        >
          <option value="">Automatic (from Gmail signals)</option>
          {sectionStages('leads').map((s) => (
            <option key={s} value={s}>
              {s} ({STAGE_INFO[s].short})
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium sm:col-span-2">
        Notes
        <textarea
          rows={3}
          value={d.notes}
          maxLength={10000}
          data-testid="input-lead-notes"
          onChange={(e) => set({ notes: e.target.value })}
          className={field}
        />
      </label>
      <p className="text-[11px] text-muted-foreground sm:col-span-2">
        Company comes from the email domain. Nothing is sent and no activity is
        recorded; Automatic stays unclassified until real Gmail signals arrive.
      </p>
      {touched && invalid && (
        <p
          role="alert"
          data-testid="text-lead-invalid"
          className="text-xs text-destructive sm:col-span-2"
        >
          {invalid}
        </p>
      )}
      {create.isError && (
        <p
          role="alert"
          data-testid="text-lead-error"
          className="text-xs text-destructive sm:col-span-2"
        >
          Not added: {errorText(create.error)} Your entries are kept.
        </p>
      )}
      <div className="flex gap-2 sm:col-span-2">
        <button
          type="submit"
          data-testid="button-lead-save"
          disabled={create.isPending || (touched && !!invalid)}
          className="rounded-sm bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-50"
        >
          {create.isPending ? 'Adding…' : 'Add lead'}
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={pending}
          data-testid="button-lead-cancel"
          className="rounded-sm border border-border px-3 py-1.5 text-xs font-medium disabled:opacity-50"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
