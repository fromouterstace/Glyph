import { ArrowLeft, ArrowRight } from 'lucide-react';
import { SequenceStepsEditor } from '@/components/sequence-steps-editor';
import { IndividualCopy } from '@/components/sequence-wizard/individual-copy';
import type { SequenceCreationWizardState } from '@/hooks/use-sequence-creation-wizard';

type Props = { wizard: SequenceCreationWizardState };

function GroupCopy({ wizard }: Props) {
  const { steps, parsedSteps } = wizard;
  return (
    <section
      className="border border-border bg-card p-4 sm:p-6"
      data-testid="section-group-copy"
    >
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3 border-b border-border pb-4">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-primary">
            Shared sequence
          </p>
          <h2 className="mt-1 font-display text-2xl font-bold">
            Write the steps
          </h2>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Each selected Lead receives this shared sequence. You can enable an
            A/B test for the complete sequence.
          </p>
        </div>
        <span
          className="border border-border bg-background px-2.5 py-1 font-mono text-xs"
          data-testid="text-copy-step-count"
        >
          {steps.length} {steps.length === 1 ? 'step' : 'steps'}
        </span>
      </div>
      <SequenceStepsEditor
        steps={steps}
        onChange={wizard.setSteps}
        disabled={wizard.busy}
      />
      {parsedSteps.problem && (
        <p
          className="mt-4 border-l-2 border-primary bg-primary/[0.045] px-3 py-2 text-sm"
          role="status"
          data-testid="status-group-copy-validation"
        >
          {parsedSteps.problem}
        </p>
      )}
    </section>
  );
}

function SubmitLabel({ wizard }: Props) {
  const group = wizard.mode === 'group';
  if (wizard.busy) {
    const label = wizard.csv.parsingCsv
      ? 'Validating CSV…'
      : group
        ? 'Saving paused sequence…'
        : 'Staging drafts…';
    return (
      <>
        <span className="size-3.5 animate-pulse rounded-full bg-primary-foreground/70" />
        {label}
      </>
    );
  }
  return (
    <>
      {group ? 'Save paused and review copy' : 'Stage drafts for review'}{' '}
      <ArrowRight className="size-4" />
    </>
  );
}

function SubmitError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div
      className="flex flex-col gap-2 border border-destructive/30 bg-destructive/[0.04] p-4"
      role="alert"
      data-testid="status-sequence-submit-error"
    >
      <p className="text-sm font-semibold">Submission did not complete</p>
      <p className="text-sm text-muted-foreground">{message}</p>
      <p className="text-xs text-muted-foreground">
        Nothing retries automatically. Review the status, then retry only when
        ready.
      </p>
    </div>
  );
}

export function CopyStep({ wizard }: Props) {
  const group = wizard.mode === 'group';
  const mismatch =
    !group && !!wizard.csv.csvFile && !wizard.csv.csvMatch?.exact;
  const submit = () =>
    void (group ? wizard.prepareGroup() : wizard.stageIndividual());
  return (
    <div className="space-y-5">
      <div
        className="flex flex-wrap items-center justify-between gap-3 border border-border bg-card px-4 py-3"
        data-testid="summary-audience"
      >
        <div className="min-w-0">
          <p className="text-xs uppercase tracking-[0.12em] text-muted-foreground">
            Audience locked in
          </p>
          <p className="mt-1 truncate text-sm font-semibold">
            {wizard.sequenceName}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span
            className="font-mono text-xs"
            data-testid="text-selected-leads-summary"
          >
            {wizard.leads.selectedIds.length} Leads selected
          </span>
          <button
            type="button"
            onClick={wizard.backToSelection}
            disabled={wizard.busy}
            data-testid="button-edit-audience"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary underline underline-offset-4 disabled:opacity-40"
          >
            <ArrowLeft className="size-3" /> Edit audience
          </button>
        </div>
      </div>
      {group ? (
        <GroupCopy wizard={wizard} />
      ) : (
        <IndividualCopy wizard={wizard} />
      )}
      <SubmitError message={wizard.submission.submitError} />
      <footer className="flex flex-col-reverse gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
        <button
          type="button"
          onClick={wizard.backToSelection}
          disabled={wizard.busy}
          data-testid="button-back-to-audience"
          className="inline-flex items-center justify-center gap-2 border border-border px-4 py-2.5 text-sm font-semibold transition hover:bg-secondary disabled:opacity-45"
        >
          <ArrowLeft className="size-4" /> Back to audience
        </button>
        <div className="flex flex-col items-stretch gap-2 sm:items-end">
          {mismatch && (
            <p
              className="text-xs text-muted-foreground"
              data-testid="hint-csv-match-required"
            >
              Resolve the CSV and selection mismatch to continue.
            </p>
          )}
          <button
            type="button"
            onClick={submit}
            disabled={
              group ? !wizard.canPrepareGroup : !wizard.canStageIndividual
            }
            data-testid="button-submit-sequence-creation"
            className="inline-flex items-center justify-center gap-2 rounded-sm bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground transition hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <SubmitLabel wizard={wizard} />
          </button>
        </div>
      </footer>
    </div>
  );
}
