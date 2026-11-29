import type {
  SequenceEnrollment,
  SequenceEnrollmentStatus,
  SequenceStatus,
  SequenceStep,
  SequenceStepInput,
} from '@workspace/api-client-react';

export const MAX_STEPS = 12;
export const MAX_ENROLL = 50;
export const POLL_MS = 15_000;
export const MAX_SEQUENCES = 100;
export const MAX_LIFETIME_ENROLLMENTS = 200;

export type StepCopyDraft = {
  subject: string;
  body: string;
  bodyHtml?: string | null;
  editorKey?: string;
};

export type StepDraft = StepCopyDraft & {
  delayHours: string;
  variantB?: StepCopyDraft;
};

export const blankStep = (first: boolean): StepDraft => ({
  subject: '',
  body: '',
  editorKey: crypto.randomUUID(),
  delayHours: first ? '0' : '48',
});

export const withVariantB = (step: StepDraft): StepDraft => ({
  ...step,
  variantB: step.variantB ?? {
    subject: step.subject,
    body: step.body,
    bodyHtml: step.bodyHtml,
    editorKey: crypto.randomUUID(),
  },
});

export const toDrafts = (steps: SequenceStep[]): StepDraft[] => {
  const drafts = steps.map((s) => ({
    subject: s.subject,
    body: s.body,
    ...(s.bodyHtml === undefined ? {} : { bodyHtml: s.bodyHtml }),
    editorKey: crypto.randomUUID(),
    delayHours: String(s.delayHours),
    ...(s.variantB
      ? {
          variantB: {
            ...s.variantB,
            editorKey: crypto.randomUUID(),
          },
        }
      : {}),
  }));
  return steps.some((s) => s.variantB) ? drafts.map(withVariantB) : drafts;
};

function copyProblem(copy: StepCopyDraft, label: string): string | null {
  if (!copy.subject.trim()) return `${label} needs a subject.`;
  if (copy.subject.length > 998) return `${label} subject is too long.`;
  if (/[\r\n]/.test(copy.subject))
    return `${label} subject contains a newline.`;
  if (!copy.body.trim()) return `${label} needs a body.`;
  if (copy.body.length > 20000) return `${label} body is too long.`;
  if ((copy.bodyHtml?.length ?? 0) > 50000)
    return `${label} formatting is too long.`;
  return null;
}

/** Returns the API steps, or a readable problem when the drafts are invalid. */
function threadedStepDraft(draft: StepDraft, index: number, first: StepDraft) {
  return index === 0
    ? draft
    : {
        ...draft,
        subject: first.subject,
        ...(draft.variantB
          ? { variantB: { ...draft.variantB, subject: first.subject } }
          : {}),
      };
}

function stepCopyInput(copy: StepCopyDraft) {
  return {
    subject: copy.subject.trim(),
    body: copy.body,
    ...(copy.bodyHtml === undefined ? {} : { bodyHtml: copy.bodyHtml }),
  };
}

function delayProblem(draft: StepDraft, index: number) {
  const delay = Number(draft.delayHours);
  const min = index === 0 ? 0 : 1;
  return draft.delayHours.trim() === '' ||
    !Number.isInteger(delay) ||
    delay < min ||
    delay > 8760
    ? `Step ${index + 1} delay must be a whole number of hours from ${min} to 8760.`
    : null;
}

export function parseSteps(
  drafts: StepDraft[],
):
  | { steps: SequenceStepInput[]; problem: null }
  | { steps: null; problem: string } {
  if (drafts.length < 1)
    return { steps: null, problem: 'Add at least one step.' };
  if (drafts.length > MAX_STEPS)
    return {
      steps: null,
      problem: `A sequence holds at most ${MAX_STEPS} steps.`,
    };
  const steps: SequenceStepInput[] = [];
  for (const [i, draft] of drafts.entries()) {
    const d = threadedStepDraft(draft, i, drafts[0]);
    const n = i + 1;
    const primaryProblem = copyProblem(d, `Step ${n}`);
    if (primaryProblem) return { steps: null, problem: primaryProblem };
    if (d.variantB) {
      const problem = copyProblem(d.variantB, `Step ${n}, variant B`);
      if (problem) return { steps: null, problem };
    }
    const problem = delayProblem(d, i);
    if (problem) return { steps: null, problem };
    steps.push({
      ...stepCopyInput(d),
      delayHours: Number(d.delayHours),
      ...(d.variantB ? { variantB: stepCopyInput(d.variantB) } : {}),
    });
  }
  return { steps, problem: null };
}

export function delayLabel(hours: number) {
  if (hours === 0) return 'right away';
  if (hours % 24 === 0) return `${hours / 24}d`;
  return `${hours}h`;
}

export const sequenceTone: Record<SequenceStatus, string> = {
  active: 'bg-[hsl(176_45%_32%)]',
  paused: 'bg-[hsl(40_70%_52%)]',
  archived: 'bg-muted-foreground/50',
};

export const enrollmentLabel: Record<SequenceEnrollmentStatus, string> = {
  active: 'Scheduled',
  processing: 'Sending',
  paused: 'Paused',
  replied: 'Replied',
  completed: 'Completed',
  cancelled: 'Cancelled',
  needs_attention: 'Needs attention',
};

export const enrollmentTone: Record<SequenceEnrollmentStatus, string> = {
  active: 'bg-[hsl(176_45%_32%)]',
  processing: 'bg-primary',
  paused: 'bg-[hsl(40_70%_52%)]',
  replied: 'bg-[hsl(203_32%_22%)]',
  completed: 'bg-[hsl(203_12%_55%)]',
  cancelled: 'bg-muted-foreground/40',
  needs_attention: 'bg-destructive',
};

export type EnrollmentAction = 'active' | 'paused' | 'cancelled';

/** Server-enforced transitions mirrored so the UI never offers a dead control. */
export function enrollmentActions(
  status: SequenceEnrollmentStatus,
): EnrollmentAction[] {
  if (status === 'active') return ['paused', 'cancelled'];
  if (status === 'paused') return ['active', 'cancelled'];
  if (status === 'needs_attention') return ['cancelled'];
  return [];
}

export const isLive = (e: SequenceEnrollment) =>
  e.status === 'active' || e.status === 'processing';
