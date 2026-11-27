import type {
  SequenceEnrollment,
  SequenceEnrollmentStatus,
  SequenceStatus,
  SequenceStep,
} from '@workspace/api-client-react';

export const MAX_STEPS = 12;
export const MAX_ENROLL = 50;
export const POLL_MS = 15_000;
export const MAX_SEQUENCES = 100;
export const MAX_LIFETIME_ENROLLMENTS = 200;

export type StepDraft = {
  subject: string;
  body: string;
  bodyHtml?: string | null;
  delayHours: string;
  editorKey?: string;
};

export const blankStep = (first: boolean): StepDraft => ({
  subject: '',
  body: '',
  editorKey: crypto.randomUUID(),
  delayHours: first ? '0' : '48',
});

export const toDrafts = (steps: SequenceStep[]): StepDraft[] =>
  steps.map((s) => ({
    subject: s.subject,
    body: s.body,
    ...(s.bodyHtml === undefined ? {} : { bodyHtml: s.bodyHtml }),
    editorKey: crypto.randomUUID(),
    delayHours: String(s.delayHours),
  }));

/** Returns the API steps, or a readable problem when the drafts are invalid. */
export function parseSteps(
  drafts: StepDraft[],
): { steps: SequenceStep[]; problem: null } | { steps: null; problem: string } {
  if (drafts.length < 1)
    return { steps: null, problem: 'Add at least one step.' };
  if (drafts.length > MAX_STEPS)
    return {
      steps: null,
      problem: `A sequence holds at most ${MAX_STEPS} steps.`,
    };
  const steps: SequenceStep[] = [];
  for (const [i, d] of drafts.entries()) {
    const n = i + 1;
    if (!d.subject.trim())
      return { steps: null, problem: `Step ${n} needs a subject.` };
    if (d.subject.length > 998)
      return { steps: null, problem: `Step ${n} subject is too long.` };
    if (!d.body.trim())
      return { steps: null, problem: `Step ${n} needs a body.` };
    if (d.body.length > 20000)
      return { steps: null, problem: `Step ${n} body is too long.` };
    if ((d.bodyHtml?.length ?? 0) > 50000)
      return { steps: null, problem: `Step ${n} formatting is too long.` };
    const delay = Number(d.delayHours);
    const min = i === 0 ? 0 : 1;
    if (
      d.delayHours.trim() === '' ||
      !Number.isInteger(delay) ||
      delay < min ||
      delay > 8760
    )
      return {
        steps: null,
        problem: `Step ${n} delay must be a whole number of hours from ${min} to 8760.`,
      };
    steps.push({
      subject: d.subject.trim(),
      body: d.body,
      ...(d.bodyHtml === undefined ? {} : { bodyHtml: d.bodyHtml }),
      delayHours: delay,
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
