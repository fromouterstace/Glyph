import { useUser } from '@clerk/react';
import {
  useSequenceCreationWizard,
  type SequenceCreationActions,
  type SequenceCreationWizardState,
} from '@/hooks/use-sequence-creation-wizard';
import { WizardHeader } from '@/components/sequence-wizard/wizard-header';
import { WizardComplete } from '@/components/sequence-wizard/wizard-complete';
import { AudienceStep } from '@/components/sequence-wizard/audience-step';
import { CopyStep } from '@/components/sequence-wizard/copy-step';
import { ReviewStep } from '@/components/sequence-wizard/review-step';

export type SequenceCreationWizardProps = SequenceCreationActions & {
  onCancel: () => void;
};

function WizardBody({ wizard }: { wizard: SequenceCreationWizardState }) {
  if (wizard.submission.complete)
    return (
      <WizardComplete
        name={wizard.sequenceName}
        note={wizard.submission.successNote}
        mode={wizard.mode}
        sequenceId={wizard.preparedSequenceId}
      />
    );
  if (wizard.step === 1) return <AudienceStep wizard={wizard} />;
  if (wizard.step === 2) return <CopyStep wizard={wizard} />;
  return <ReviewStep wizard={wizard} />;
}

function SequenceCreationWizardForm({
  onCancel,
  ...actions
}: SequenceCreationWizardProps) {
  const wizard = useSequenceCreationWizard(actions);
  const { complete, successNote } = wizard.submission;
  return (
    <section
      className="mx-auto w-full max-w-5xl space-y-5 pb-8"
      data-testid="sequence-creation-wizard"
    >
      <WizardHeader
        complete={complete}
        successNote={successNote}
        step={wizard.step}
        mode={wizard.mode}
      />
      <WizardBody wizard={wizard} />
      <footer className="flex justify-end border-t border-border pt-3">
        <button
          type="button"
          onClick={onCancel}
          disabled={wizard.busy}
          data-testid="button-cancel-sequence-creation"
          className="px-3 py-2 text-sm font-medium text-muted-foreground transition hover:text-foreground disabled:opacity-40"
        >
          {complete ? 'Close' : 'Cancel'}
        </button>
      </footer>
    </section>
  );
}

export function SequenceCreationWizard(props: SequenceCreationWizardProps) {
  const { user } = useUser();
  return <SequenceCreationWizardForm key={user?.id ?? ''} {...props} />;
}

export default SequenceCreationWizard;
