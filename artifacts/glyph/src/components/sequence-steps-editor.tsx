import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { MAX_STEPS, blankStep, type StepDraft } from '@/lib/sequences';
import { RichEmailEditor } from '@/components/rich-email-editor';

const field =
  'w-full rounded-sm border border-input bg-background px-2.5 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60';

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
  const move = (i: number, by: number) => {
    const next = [...steps];
    const [s] = next.splice(i, 1);
    next.splice(i + by, 0, s);
    onChange(next);
  };
  return (
    <div className="space-y-3">
      <div className="border border-border bg-secondary/40 p-3 text-xs space-y-1">
        <p className="font-semibold">Personalize subjects and message bodies</p>
        <p>
          Type <code>{'{{First name}}'}</code>, <code>{'{{Last name}}'}</code>,{' '}
          <code>{'{{Full name}}'}</code>, <code>{'{{COMPANY}}'}</code> or{' '}
          <code>{'{{Email}}'}</code>. Capitalization does not matter; Salesforce
          API names such as <code>{'{{FirstName}}'}</code> work too.
        </p>
        <p>
          Use Add Salesforce leads to supply company values and preview saved
          copy for a Lead. Save edits before previewing or enrolling. Missing or
          unsupported fields block enrollment. Each recipient keeps their own
          personalized copy; later edits do not rewrite existing enrollments.
        </p>
        <p>
          Use fields in text only, not link destinations. Other Salesforce
          fields and custom fields are not supported.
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
            <div className="grid gap-2 sm:grid-cols-[1fr_9rem]">
              <label className="text-xs font-medium">
                Subject
                <input
                  className={field + ' mt-1'}
                  value={s.subject}
                  maxLength={998}
                  disabled={disabled}
                  data-testid={`input-step-subject-${i}`}
                  onChange={(e) => patch(i, { subject: e.target.value })}
                />
              </label>
              <label className="text-xs font-medium">
                Delay (hours)
                <input
                  className={field + ' mt-1 font-mono'}
                  type="number"
                  min={i === 0 ? 0 : 1}
                  max={8760}
                  step={1}
                  inputMode="numeric"
                  value={s.delayHours}
                  disabled={disabled}
                  data-testid={`input-step-delay-${i}`}
                  onChange={(e) => patch(i, { delayHours: e.target.value })}
                />
              </label>
              <p className="-mt-1 text-[11px] text-muted-foreground sm:col-span-2">
                {i === 0
                  ? 'Measured from enrollment. The first send is never sooner than one minute.'
                  : 'At least 1 hour, measured from the confirmed send of the previous step.'}
              </p>
              <div
                className="min-w-0 sm:col-span-2"
                role="group"
                aria-label={`Step ${i + 1} body`}
                data-testid={`input-step-body-${i}`}
              >
                <p className="mb-1 text-xs font-medium">Body</p>
                <div className="border border-input">
                  <RichEmailEditor
                    value={s.bodyHtml ?? ''}
                    plainText={s.body}
                    disabled={disabled}
                    onChange={(bodyHtml, body) => patch(i, { bodyHtml, body })}
                  />
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Uses the web composer formatting tools. Saving does not send;
                  the sequence supplies recipients and timing.
                </p>
              </div>
            </div>
          </li>
        ))}
      </ol>
      <button
        type="button"
        data-testid="button-add-step"
        disabled={disabled || steps.length >= MAX_STEPS}
        onClick={() => onChange([...steps, blankStep(false)])}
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
