import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import {
  MAX_STEPS,
  blankStep,
  withVariantB,
  type StepDraft,
} from '@/lib/sequences';
import { SequenceStepFields } from '@/components/sequence-step-content';

export function SequenceStepsEditor({
  steps,
  onChange,
  disabled,
}: {
  steps: StepDraft[];
  onChange: (next: StepDraft[]) => void;
  disabled?: boolean;
}) {
  const patch = (i: number, p: Partial<StepDraft>) =>
    onChange(steps.map((s, j) => (j === i ? { ...s, ...p } : s)));
  const testing = steps.some((step) => step.variantB);
  const move = (i: number, by: number) => {
    const next = [...steps];
    const [s] = next.splice(i, 1);
    next.splice(i + by, 0, s);
    onChange(next);
  };
  return (
    <div className="space-y-3">
      <label className="flex items-center gap-2 text-sm font-medium">
        <input
          type="checkbox"
          data-testid="checkbox-sequence-ab"
          checked={testing}
          disabled={disabled}
          onChange={(event) =>
            onChange(
              steps.map((step) => {
                if (event.target.checked) return withVariantB(step);
                return { ...step, variantB: undefined };
              }),
            )
          }
        />
        A/B test entire sequence
      </label>
      <p className="text-xs text-muted-foreground">
        New enrollments are balanced between A and B within this test version.
        Each person keeps that variant for every step. Existing enrollments keep
        their saved copy; saving changed copy starts a new version. Follow-ups
        keep that person’s first email subject.
      </p>
      <div className="border border-border bg-secondary/40 p-3 text-xs space-y-1">
        <p className="font-semibold">Personalize subjects and message bodies</p>
        <p>
          Use Insert field on any step to add any readable standard or custom
          Salesforce Lead field, for example <code>{'{{Lead.Custom__c}}'}</code>
          . Values resolve separately for each enrolled Salesforce Lead.
        </p>
        <p>
          Shorthand such as <code>{'{{First name}}'}</code>,{' '}
          <code>{'{{Last name}}'}</code>, <code>{'{{Full name}}'}</code>,{' '}
          <code>{'{{COMPANY}}'}</code> and <code>{'{{Email}}'}</code> still
          works; capitalization does not matter.
        </p>
        <p>
          Save edits before previewing or enrolling with Add Salesforce leads. A
          field that is empty or unreadable for a Lead blocks that Lead's
          enrollment. Each recipient keeps their own personalized copy; later
          edits do not rewrite existing enrollments. Use fields in text only,
          not link destinations.
        </p>
      </div>
      <ol className="space-y-3">
        {steps.map((s, i) => (
          <li
            key={s.editorKey ?? i}
            data-testid={`card-step-${i}`}
            className="grid gap-2 border border-border bg-card p-3 md:grid-cols-[3rem_1fr]"
          >
            <div className="flex items-center gap-1 md:flex-col md:items-start">
              <span className="font-display text-2xl font-extrabold text-primary">
                {String(i + 1).padStart(2, '0')}
              </span>
              <button
                type="button"
                aria-label={`Move step ${i + 1} up`}
                data-testid={`button-step-up-${i}`}
                disabled={disabled || i === 0}
                onClick={() => move(i, -1)}
                className="rounded-sm p-1 text-muted-foreground hover:bg-secondary disabled:opacity-30"
              >
                <ArrowUp className="size-3.5" />
              </button>
              <button
                type="button"
                aria-label={`Move step ${i + 1} down`}
                data-testid={`button-step-down-${i}`}
                disabled={disabled || i === steps.length - 1}
                onClick={() => move(i, 1)}
                className="rounded-sm p-1 text-muted-foreground hover:bg-secondary disabled:opacity-30"
              >
                <ArrowDown className="size-3.5" />
              </button>
              <button
                type="button"
                aria-label={`Remove step ${i + 1}`}
                data-testid={`button-step-remove-${i}`}
                disabled={disabled || steps.length === 1}
                onClick={() => onChange(steps.filter((_, j) => j !== i))}
                className="rounded-sm p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-30"
              >
                <Trash2 className="size-3.5" />
              </button>
            </div>
            <SequenceStepFields
              index={i}
              step={s}
              disabled={disabled}
              patch={(p) => patch(i, p)}
            />
          </li>
        ))}
      </ol>
      <button
        type="button"
        data-testid="button-add-step"
        disabled={disabled || steps.length >= MAX_STEPS}
        onClick={() => {
          const step = blankStep(false);
          onChange([...steps, testing ? withVariantB(step) : step]);
        }}
        className="inline-flex items-center gap-1.5 rounded-sm border border-dashed border-border px-3 py-1.5 text-xs font-medium hover:border-primary hover:text-primary disabled:opacity-40"
      >
        <Plus className="size-3.5" /> Add step
        <span className="font-mono text-muted-foreground">
          {steps.length}/{MAX_STEPS}
        </span>
      </button>
    </div>
  );
}
