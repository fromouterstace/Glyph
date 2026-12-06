import { RefreshCw, ShieldCheck, Users } from 'lucide-react';
import type {
  CreationMode,
  SequenceCreationWizardState,
} from '@/hooks/use-sequence-creation-wizard';

function ModeOption({
  value,
  mode,
  title,
  description,
  onChange,
}: {
  value: CreationMode;
  mode: CreationMode;
  title: string;
  description: string;
  onChange: (mode: CreationMode) => void;
}) {
  return (
    <label
      className={`flex cursor-pointer gap-3 border p-3 transition ${mode === value ? 'border-primary bg-primary/[0.045]' : 'border-border hover:bg-secondary/40'}`}
      data-testid={`option-${value}-sequence`}
    >
      <input
        type="radio"
        name="sequence-mode"
        value={value}
        checked={mode === value}
        onChange={() => onChange(value)}
        data-testid={`radio-sequence-${value}`}
        className="mt-1 accent-primary"
      />
      <span>
        <span className="block text-sm font-semibold">{title}</span>
        <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
          {description}
        </span>
      </span>
    </label>
  );
}

export function SequenceDetails({
  wizard,
}: {
  wizard: SequenceCreationWizardState;
}) {
  const { nameError, busy, mode, changeMode } = wizard;
  return (
    <section
      className="border border-border bg-card p-4 sm:p-5"
      data-testid="section-sequence-details"
    >
      <div className="mb-4 flex items-start gap-3">
        <span className="flex size-8 items-center justify-center rounded-sm bg-secondary text-secondary-foreground">
          <Users className="size-4" />
        </span>
        <div>
          <h2 className="font-semibold">Sequence details</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Name this cohort and choose how its copy will be managed.
          </p>
        </div>
      </div>
      <div className="space-y-2">
        <label htmlFor="sequence-name" className="text-sm font-medium">
          Sequence name
        </label>
        <input
          id="sequence-name"
          value={wizard.sequenceNameInput}
          onChange={(event) => wizard.setSequenceNameInput(event.target.value)}
          onBlur={() => wizard.setNameTouched(true)}
          maxLength={120}
          disabled={busy}
          placeholder="For example, Q3 operations leaders"
          data-testid="input-sequence-name"
          aria-invalid={!!nameError}
          aria-describedby={nameError ? 'sequence-name-error' : undefined}
          className="h-10 w-full rounded-sm border border-input bg-background px-3 text-sm outline-none transition focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
        />
        {nameError && (
          <p
            id="sequence-name-error"
            className="text-xs text-destructive"
            data-testid="status-sequence-name-error"
          >
            {nameError}
          </p>
        )}
      </div>
      <fieldset className="mt-5 space-y-2" disabled={busy}>
        <legend className="mb-2 text-sm font-medium">Sequence type</legend>
        <ModeOption
          value="group"
          mode={mode}
          onChange={changeMode}
          title="Group sequence"
          description="Shared copy for everyone, with the existing A/B test option. Up to 50 Leads."
        />
        <ModeOption
          value="individual"
          mode={mode}
          onChange={changeMode}
          title="Individualized cohort"
          description="One tailored CSV row per Lead. Drafts wait for reviewer approval. Up to 200 Leads."
        />
      </fieldset>
    </section>
  );
}

function AccessStatus({ wizard }: { wizard: SequenceCreationWizardState }) {
  const { access, admin } = wizard.leads;
  if (access.isPending)
    return (
      <div
        className="mt-3 space-y-2"
        role="status"
        data-testid="skeleton-admin-access"
      >
        <div className="h-3 w-3/4 animate-pulse bg-secondary" />
        <div className="h-3 w-1/2 animate-pulse bg-secondary" />
        <span className="sr-only">Checking administrator access</span>
      </div>
    );
  if (access.isError)
    return (
      <div
        className="mt-2 space-y-2"
        role="alert"
        data-testid="status-admin-access-error"
      >
        <p className="text-sm text-destructive">
          Could not confirm administrator access.
        </p>
        <button
          type="button"
          onClick={() => void access.refetch()}
          data-testid="button-retry-admin-access"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary underline underline-offset-4"
        >
          <RefreshCw className="size-3" /> Retry access check
        </button>
      </div>
    );
  if (!admin)
    return (
      <p
        className="mt-1 text-sm text-muted-foreground"
        role="status"
        data-testid="status-admin-required"
      >
        A Glyph administrator is required to use the shared Salesforce
        connection.
      </p>
    );
  return (
    <p
      className="mt-1 text-xs leading-relaxed text-muted-foreground"
      data-testid="status-admin-confirmed"
    >
      Administrator access confirmed. Only Leads without a disabled reason can
      be selected.
    </p>
  );
}

export function SalesforceAccess({
  wizard,
}: {
  wizard: SequenceCreationWizardState;
}) {
  return (
    <section
      className="border border-border bg-card p-4 sm:p-5"
      data-testid="section-salesforce-access"
    >
      <div className="flex items-start gap-3">
        <span className="flex size-8 items-center justify-center rounded-sm bg-accent text-accent-foreground">
          <ShieldCheck className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold">Salesforce access</h2>
          <AccessStatus wizard={wizard} />
        </div>
      </div>
    </section>
  );
}
