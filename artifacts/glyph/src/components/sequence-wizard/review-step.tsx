import { ArrowRight, Link as LinkIcon } from 'lucide-react';
import { Link } from 'wouter';
import { SalesforceCopyPreview } from '@/components/salesforce-copy-preview';
import { PUBLISHED_GLYPH_ORIGIN } from '@/lib/tracking-origin';
import type { SequenceCreationWizardState } from '@/hooks/use-sequence-creation-wizard';

type Props = { wizard: SequenceCreationWizardState };

function PreviewActivationBlock() {
  return (
    <div
      id="sequence-wizard-enrollment-preview"
      role="status"
      className="border border-primary/30 bg-primary/[0.06] p-3 text-sm"
      data-testid="status-preview-activation-blocked"
    >
      <p className="font-semibold">
        Not enrolled: automatic enrollment is unavailable in Preview.
      </p>
      <p>
        Enrollment schedules real emails. The sequence stays saved paused here.
        Open the published app, choose an active sequence you own, select the
        leads and confirm permission there. Preview sequences and selections do
        not transfer automatically.
      </p>
      <a
        href={`${PUBLISHED_GLYPH_ORIGIN}/sequences`}
        target="_blank"
        rel="noopener noreferrer"
        className="font-semibold text-primary underline"
      >
        Open published Glyph sequences
      </a>
    </div>
  );
}

function PermissionSection({ wizard }: Props) {
  return (
    <section className="border border-border bg-secondary/35 p-4">
      <label
        className="flex cursor-pointer items-start gap-3 text-sm"
        data-testid="label-permission-confirmation"
      >
        <input
          type="checkbox"
          checked={wizard.permissionConfirmed}
          onChange={(event) =>
            wizard.setPermissionConfirmed(event.target.checked)
          }
          disabled={wizard.busy}
          data-testid="checkbox-group-permission"
          className="mt-0.5 accent-primary"
        />
        <span>
          <span className="block font-semibold">
            Confirm permission for automatic email
          </span>
          <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">
            I have permission to email these Leads automatically and share their
            imported contact details in Glyph. This confirmation activates the
            sequence and submits the selected Leads for enrollment.
          </span>
        </span>
      </label>
      {!wizard.previewReady && (
        <p
          className="mt-3 text-xs text-muted-foreground"
          data-testid="hint-group-preview-required"
        >
          Preview personalized copy for a selected Lead before continuing.
        </p>
      )}
    </section>
  );
}

export function ReviewStep({ wizard }: Props) {
  const { preparedSequenceId, submission, preview } = wizard;
  return (
    <div className="space-y-5" data-testid="section-group-review">
      <section className="border border-border bg-card p-4 sm:p-6">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-primary">
              Saved paused · no emails scheduled
            </p>
            <h2 className="mt-1 font-display text-2xl font-bold">
              Review personalized copy
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Preview the saved copy for at least one selected Lead before
              activation and enrollment.
            </p>
          </div>
          {preparedSequenceId && (
            <Link
              href={`/sequences/${preparedSequenceId}`}
              className="inline-flex items-center gap-1 text-sm font-semibold text-primary underline underline-offset-4"
            >
              Edit saved sequence <LinkIcon className="size-3.5" />
            </Link>
          )}
        </div>
        <SalesforceCopyPreview
          sequenceId={preparedSequenceId}
          organizationId={wizard.leads.organizationId}
          leads={wizard.leads.selectedLeads}
          disabled={wizard.busy}
          onPreviewChange={wizard.setPreviewReady}
        />
      </section>
      <PermissionSection wizard={wizard} />
      {submission.submitError && (
        <div
          className="border border-destructive/30 bg-destructive/[0.04] p-4"
          role="alert"
          data-testid="status-sequence-submit-error"
        >
          <p className="text-sm font-semibold">Enrollment did not complete</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {submission.submitError}
          </p>
        </div>
      )}
      <footer className="flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-muted-foreground">
          {wizard.previewReady
            ? 'Preview checked. Activation and enrollment require your final confirmation.'
            : 'The sequence remains paused until copy is previewed and you confirm enrollment.'}
        </p>
        <button
          type="button"
          onClick={() => void wizard.enrollGroup()}
          disabled={!wizard.canEnrollGroup}
          aria-describedby={
            preview ? 'sequence-wizard-enrollment-preview' : undefined
          }
          data-testid="button-activate-and-enroll"
          className="inline-flex items-center justify-center gap-2 rounded-sm bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground transition hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-45"
        >
          {wizard.busy
            ? 'Activating and enrolling…'
            : 'Activate and enroll selected Leads'}
          <ArrowRight className="size-4" />
        </button>
      </footer>
      {preview && <PreviewActivationBlock />}
    </div>
  );
}
