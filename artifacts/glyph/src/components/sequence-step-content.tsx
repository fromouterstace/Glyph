import { useState } from 'react';
import type { StepCopyDraft, StepDraft } from '@/lib/sequences';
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
  testIdSuffix = '',
  label = 'Subject',
}: {
  index: number;
  step: StepCopyDraft;
  disabled?: boolean;
  caret: ReturnType<typeof useCaretInput>;
  onChange: (subject: string) => void;
  testIdSuffix?: string;
  label?: string;
}) {
  if (index > 0)
    return (
      <p
        className="text-xs text-muted-foreground sm:col-span-2"
        data-testid={`text-step-thread-subject-${index}${testIdSuffix}`}
      >
        Subject: uses this recipient’s first sequence email subject, including
        its assigned A/B variant. This follow-up stays in that conversation.
      </p>
    );
  return (
    <label className="text-xs font-medium">
      {label}
      <input
        className={field + ' mt-1'}
        value={step.subject}
        maxLength={998}
        disabled={disabled}
        data-testid={`input-step-subject-${index}${testIdSuffix}`}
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
  testIdSuffix = '',
  label = `Step ${index + 1} body`,
}: {
  index: number;
  step: StepCopyDraft;
  disabled?: boolean;
  caret: ReturnType<typeof useCaretInput>;
  patch: (p: Partial<StepCopyDraft>) => void;
  testIdSuffix?: string;
  label?: string;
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
      aria-label={label}
      data-testid={`input-step-body-${index}${testIdSuffix}`}
    >
      <div className="mb-2">
        <SalesforceFieldInsert
          mode="lead"
          testId={`button-step-insert-field-${index}${testIdSuffix}`}
          disabled={disabled}
          targets={
            index === 0
              ? [
                  { id: 'subject', label: 'Subject' },
                  { id: 'body', label: 'Body' },
                ]
              : [{ id: 'body', label: 'Body' }]
          }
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

function SequenceStepCopyFields({
  index,
  step,
  disabled,
  patch,
  variant,
}: {
  index: number;
  step: StepCopyDraft;
  disabled?: boolean;
  patch: (p: Partial<StepCopyDraft>) => void;
  variant: 'A' | 'B';
}) {
  const caret = useCaretInput();
  const suffix = variant === 'A' ? '' : '-b';
  return (
    <section
      className="grid gap-2 border-t border-border pt-2 sm:grid-cols-[1fr_9rem]"
      aria-label={`Variant ${variant} copy`}
    >
      <h4 className="font-semibold sm:col-span-2">
        Variant {variant}
        {variant === 'A' ? ' · current copy' : ' · test copy'}
      </h4>
      <SequenceStepSubject
        index={index}
        step={step}
        disabled={disabled}
        caret={caret}
        testIdSuffix={suffix}
        label={`Variant ${variant} subject`}
        onChange={(subject) => patch({ subject })}
      />
      <SequenceStepBody
        index={index}
        step={step}
        disabled={disabled}
        caret={caret}
        testIdSuffix={suffix}
        label={`Step ${index + 1} variant ${variant} body`}
        patch={patch}
      />
    </section>
  );
}

export function SequenceStepFields({
  index: i,
  step: s,
  disabled,
  canTest,
  patch,
}: {
  index: number;
  step: StepDraft;
  disabled?: boolean;
  canTest: boolean;
  patch: (p: Partial<StepDraft>) => void;
}) {
  const variantB = s.variantB;
  return (
    <div className="space-y-3">
      <label className="flex items-center gap-2 text-xs font-medium">
        <input
          type="checkbox"
          checked={!!variantB}
          disabled={disabled || !canTest}
          data-testid={`checkbox-step-ab-${i}`}
          onChange={(event) =>
            patch({
              variantB: event.target.checked
                ? {
                    subject: s.subject,
                    body: s.body,
                    bodyHtml: s.bodyHtml,
                    editorKey: crypto.randomUUID(),
                  }
                : undefined,
            })
          }
        />
        Test this step with variant B
      </label>
      <p className="text-[11px] text-muted-foreground">
        Recipients are randomly split 50/50 at enrollment. Their assignment and
        copy stay fixed; the same delay is used for both variants.
        {!canTest && ' Only one step can be tested at a time.'}
      </p>
      <SequenceStepCopyFields
        index={i}
        step={s}
        disabled={disabled}
        variant="A"
        patch={(copy) => patch(copy)}
      />
      {variantB && (
        <SequenceStepCopyFields
          key={variantB.editorKey}
          index={i}
          step={variantB}
          disabled={disabled}
          variant="B"
          patch={(copy) =>
            patch({
              variantB: {
                ...variantB,
                ...copy,
                subject: copy.subject ?? variantB.subject,
                body: copy.body ?? variantB.body,
              },
            })
          }
        />
      )}
      <div className="grid gap-2 sm:grid-cols-[1fr_9rem]">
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
      </div>
    </div>
  );
}
