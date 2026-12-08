import { Clock } from 'lucide-react';
import type { IndividualDraftStep } from '@workspace/api-client-react';
import { clock } from '@/lib/individual-sequences';

const field =
  'mt-1 w-full rounded-sm border border-input bg-background px-2.5 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60';

export function StepEditor({
  steps,
  disabled,
  onChange,
}: {
  steps: IndividualDraftStep[];
  disabled: boolean;
  onChange: (index: number, patch: Partial<IndividualDraftStep>) => void;
}) {
  return (
    <ol className="space-y-3">
      {steps.map((step, index) => (
        <li
          key={index}
          className="border border-border bg-card"
          data-testid={`step-${index}`}
        >
          <div className="flex flex-wrap items-center gap-3 border-b border-border bg-secondary/50 px-3 py-2">
            <span className="font-mono text-[11px] font-medium">
              STEP {index + 1}
            </span>
            <span className="inline-flex items-center gap-1 font-mono text-[11px] text-muted-foreground">
              <Clock className="size-3" /> {step.sendDate}{' '}
              {clock(step.sendTime)}
            </span>
            {index > 0 && (
              <span className="text-[11px] text-muted-foreground">
                Follow-up in thread
              </span>
            )}
          </div>
          <div className="grid gap-3 p-3 md:grid-cols-[1fr_9rem_7rem]">
            <label className="text-xs font-medium">
              Subject
              <input
                value={step.subject}
                maxLength={998}
                disabled={disabled}
                onChange={(event) =>
                  onChange(index, { subject: event.target.value })
                }
                data-testid={`input-subject-${index}`}
                className={field}
              />
            </label>
            <label className="text-xs font-medium">
              Local date
              <input
                type="date"
                value={step.sendDate}
                disabled={disabled}
                onChange={(event) =>
                  onChange(index, { sendDate: event.target.value })
                }
                data-testid={`input-date-${index}`}
                className={field}
              />
            </label>
            <label className="text-xs font-medium">
              Local time
              <input
                type="time"
                value={step.sendTime}
                disabled={disabled}
                onChange={(event) =>
                  onChange(index, { sendTime: event.target.value })
                }
                data-testid={`input-time-${index}`}
                className={field}
              />
            </label>
            <label className="text-xs font-medium md:col-span-3">
              Body
              <textarea
                value={step.body}
                rows={7}
                maxLength={20000}
                disabled={disabled}
                onChange={(event) =>
                  onChange(index, { body: event.target.value })
                }
                data-testid={`input-body-${index}`}
                className={`${field} font-sans leading-relaxed`}
              />
            </label>
          </div>
        </li>
      ))}
    </ol>
  );
}
