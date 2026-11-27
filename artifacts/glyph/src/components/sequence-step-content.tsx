import { useState } from 'react';
import type { StepDraft } from '@/lib/sequences';
import { RichEmailEditor } from '@/components/rich-email-editor';
import { SalesforceFieldInsert } from '@/components/salesforce-field-insert';
import { useCaretInput } from '@/hooks/use-caret-input';
import type { FieldTarget, InlineInsertion } from '@/lib/salesforce-fields';

const field =
  'w-full rounded-sm border border-input bg-background px-2.5 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60';

export function SequenceStepSubject({
  index,
  step,
  disabled,
  caret,
  onChange,
}: {
  index: number;
  step: StepDraft;
  disabled?: boolean;
  caret: ReturnType<typeof useCaretInput>;
  onChange: (subject: string) => void;
}) {
  return (
    <label className="text-xs font-medium">
      Subject
      <input
        className={field + ' mt-1'}
        value={step.subject}
        maxLength={998}
        disabled={disabled}
        data-testid={`input-step-subject-${index}`}
        {...caret.track}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

/** Step body plus a Lead field token inserter for subject and body. */
export function SequenceStepBody({
  index,
  step,
  disabled,
  caret,
  patch,
}: {
  index: number;
  step: StepDraft;
  disabled?: boolean;
  caret: ReturnType<typeof useCaretInput>;
  patch: (p: Partial<StepDraft>) => void;
}) {
  const [insertion, setInsertion] = useState<InlineInsertion | null>(null);
  const insert = (target: FieldTarget, token: string) => {
    if (target === 'body') {
      setInsertion({ id: crypto.randomUUID(), text: token });
      return null;
    }
    const next = caret.splice(step.subject, token, 998);
    if (next === null)
      return 'That token would make the subject longer than 998 characters.';
    patch({ subject: next });
    return null;
  };
  return (
    <div
      className="min-w-0 sm:col-span-2"
      role="group"
      aria-label={`Step ${index + 1} body`}
      data-testid={`input-step-body-${index}`}
    >
      <div className="mb-2">
        <SalesforceFieldInsert
          mode="lead"
          testId={`button-step-insert-field-${index}`}
          disabled={disabled}
          targets={[
            { id: 'subject', label: 'Subject' },
            { id: 'body', label: 'Body' },
          ]}
          onInsert={insert}
        />
      </div>
      <p className="mb-1 text-xs font-medium">Body</p>
      <div className="border border-input">
        <RichEmailEditor
          value={step.bodyHtml ?? ''}
          plainText={step.body}
          disabled={disabled}
          inlineInsert={insertion ?? undefined}
          onChange={(bodyHtml, body) => patch({ bodyHtml, body })}
        />
      </div>
      <p className="mt-1 text-[11px] text-muted-foreground">
        Uses the web composer formatting tools. Saving does not send; the
        sequence supplies recipients and timing.
      </p>
    </div>
  );
}

export function SequenceStepFields({
  index: i,
  step: s,
  disabled,
  patch,
}: {
  index: number;
  step: StepDraft;
  disabled?: boolean;
  patch: (p: Partial<StepDraft>) => void;
}) {
  const caret = useCaretInput();
  return (
    <div className="grid gap-2 sm:grid-cols-[1fr_9rem]">
      <SequenceStepSubject
        index={i}
        step={s}
        disabled={disabled}
        caret={caret}
        onChange={(subject) => patch({ subject })}
      />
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
          onChange={(e) => patch({ delayHours: e.target.value })}
        />
      </label>
      <p className="-mt-1 text-[11px] text-muted-foreground sm:col-span-2">
        {i === 0
          ? 'Measured from enrollment. The first send is never sooner than one minute.'
          : 'At least 1 hour, measured from the confirmed send of the previous step.'}
      </p>
      <SequenceStepBody
        index={i}
        step={s}
        disabled={disabled}
        caret={caret}
        patch={patch}
      />
    </div>
  );
}
