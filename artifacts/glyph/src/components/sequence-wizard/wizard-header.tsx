import { Check } from 'lucide-react';
import type {
  CreationMode,
  WizardStep,
} from '@/hooks/use-sequence-creation-wizard';

function dotClass(step: WizardStep, index: WizardStep) {
  if (step === index) return 'bg-primary text-primary-foreground';
  if (step > index) return 'bg-accent text-accent-foreground';
  return 'bg-secondary text-muted-foreground';
}

function StepDot({
  step,
  index,
  label,
}: {
  step: WizardStep;
  index: WizardStep;
  label: string;
}) {
  return (
    <>
      <span
        className={`flex size-7 items-center justify-center rounded-full ${dotClass(step, index)}`}
      >
        {step > index ? <Check className="size-3.5" /> : String(index)}
      </span>
      <span className={step === index ? 'text-foreground' : ''}>{label}</span>
    </>
  );
}

export function WizardProgress({
  step,
  mode,
}: {
  step: WizardStep;
  mode: CreationMode;
}) {
  const total = mode === 'group' ? 3 : 2;
  return (
    <div
      className="flex items-center gap-2 text-xs font-medium text-muted-foreground"
      data-testid="status-wizard-progress"
      aria-label={`Step ${Math.min(step, total)} of ${total}`}
    >
      <StepDot step={step} index={1} label="Audience" />
      <span className="h-px w-6 bg-border" />
      <StepDot step={step} index={2} label="Copy" />
      {mode === 'group' && (
        <>
          <span className="h-px w-6 bg-border" />
          <StepDot step={step} index={3} label="Review" />
        </>
      )}
    </div>
  );
}

export function WizardHeader({
  complete,
  successNote,
  step,
  mode,
}: {
  complete: boolean;
  successNote: string;
  step: WizardStep;
  mode: CreationMode;
}) {
  return (
    <header className="flex flex-col gap-4 border-b border-border pb-5 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-primary">
          Sequence setup
        </p>
        <h1 className="mt-1 font-display text-3xl font-extrabold tracking-tight">
          {complete ? 'Sequence ready' : 'Create a sequence'}
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
          {complete
            ? successNote
            : 'Choose the audience first, then add the copy. Your selection stays with you while you browse Salesforce results.'}
        </p>
      </div>
      {!complete && <WizardProgress step={step} mode={mode} />}
    </header>
  );
}
