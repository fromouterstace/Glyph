import type { SdrOutreachStep } from '@workspace/api-client-react';
import { FIELD, KICKER, StageNumber } from '@/components/sdr-outreach-bits';
import {
  BODY_MAX,
  cumulativeHours,
  DELAY_MAX,
  patchStep,
  scheduleLabel,
  SUBJECT_MAX,
} from '@/lib/sdr-outreach';

type Patch = Parameters<typeof patchStep>[1];

function StepCard({
  s,
  i,
  total,
  locked,
  onPatch,
}: {
  s: SdrOutreachStep;
  i: number;
  total: number;
  locked: boolean;
  onPatch: (p: Patch) => void;
}) {
  return (
    <li className="space-y-2 px-4 py-3" data-testid={`step-${i}`}>
      <div className="flex flex-wrap items-center gap-2">
        <StageNumber n={i + 1} done={locked} />
        <span className="font-display text-sm font-bold">Email {i + 1}</span>
        <span
          className="font-mono text-[10px] text-muted-foreground"
          data-testid={`text-step-schedule-${i}`}
        >
          {scheduleLabel(i, s.delayHours, total)}
        </span>
      </div>
      {i > 0 && (
        <p
          className="text-[11px] text-muted-foreground"
          data-testid={`text-step-subject-note-${i}`}
        >
          Follow-ups keep the first subject so they stay in the same thread.
          Edit it on email 1.
        </p>
      )}
      <input
        aria-label={`Email ${i + 1} subject`}
        readOnly={i > 0}
        data-testid={`input-step-subject-${i}`}
        value={s.subject}
        maxLength={SUBJECT_MAX}
        disabled={locked}
        onChange={(e) => i === 0 && onPatch({ subject: e.target.value })}
        className={`${FIELD} font-medium ${i > 0 ? 'bg-secondary/50 text-muted-foreground' : ''}`}
      />
      <textarea
        aria-label={`Email ${i + 1} body`}
        data-testid={`input-step-body-${i}`}
        value={s.body}
        maxLength={BODY_MAX}
        disabled={locked}
        rows={7}
        onChange={(e) => onPatch({ body: e.target.value })}
        className={`${FIELD} leading-relaxed`}
      />
      <label className="flex items-center gap-2">
        <span className={KICKER}>
          {i === 0 ? 'Wait after enrollment' : 'Wait after previous'}
        </span>
        <input
          type="number"
          min={0}
          max={DELAY_MAX}
          step={1}
          data-testid={`input-step-delay-${i}`}
          value={s.delayHours}
          disabled={locked}
          onChange={(e) =>
            onPatch({ delayHours: Math.trunc(Number(e.target.value) || 0) })
          }
          className={`${FIELD} w-24 font-mono`}
        />
        <span className="text-xs text-muted-foreground">hours</span>
      </label>
    </li>
  );
}

/** One shared subject: email 1 drives all three so follow-ups thread. */
export function applyPatch(steps: SdrOutreachStep[], i: number, p: Patch) {
  return steps.map((x, j) => {
    if (j === i) return patchStep(x, p);
    if (p.subject !== undefined && i === 0)
      return patchStep(x, { subject: p.subject });
    return x;
  });
}

export function SdrDraftSteps({
  steps,
  locked,
  onChange,
}: {
  steps: SdrOutreachStep[];
  locked: boolean;
  onChange: (steps: SdrOutreachStep[]) => void;
}) {
  const totals = cumulativeHours(steps);
  return (
    <div>
      <p className="px-4 pt-3 text-xs text-muted-foreground">
        Plain-text editing. Editing a body replaces any formatted version with
        your text. Delays are targets: actual send times depend on the sending
        queue and mailbox limits.
      </p>
      <ol className="divide-y divide-border">
        {steps.map((s, i) => (
          <StepCard
            key={i}
            s={s}
            i={i}
            total={totals[i]}
            locked={locked}
            onPatch={(p) => onChange(applyPatch(steps, i, p))}
          />
        ))}
      </ol>
    </div>
  );
}
