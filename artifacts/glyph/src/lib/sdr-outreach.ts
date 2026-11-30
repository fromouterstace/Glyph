import type {
  SdrOutreachDraft,
  SdrOutreachStep,
} from '@workspace/api-client-react';

export const OFFERING_MIN = 30;
export const OFFERING_MAX = 4000;
export const MAX_RECIPIENTS = 200;
export const STEP_COUNT = 3;
export const SUBJECT_MAX = 500;
export const BODY_MAX = 10000;
export const DELAY_MAX = 8760;
export const DRAFTS_PREFIX = '/api/glyph/sdr/drafts';

export type DraftStatus = SdrOutreachDraft['status'];

export const STATUS_LABEL: Record<DraftStatus, string> = {
  queued: 'Queued',
  running: 'Researching',
  draft: 'Ready to review',
  insufficient: 'Not enough evidence',
  failed: 'Failed',
  approved: 'Approved, not enrolled',
  enrolled: 'Enrolled',
};

export const STATUS_TONE: Record<DraftStatus, string> = {
  queued: 'border-border text-muted-foreground',
  running: 'border-primary/40 text-primary',
  draft: 'border-accent-foreground/30 bg-accent text-accent-foreground',
  insufficient: 'border-dashed border-border text-muted-foreground',
  failed: 'border-destructive/40 text-destructive',
  approved: 'border-[hsl(var(--chart-4))] text-[hsl(32_70%_34%)]',
  enrolled: 'border-foreground/40 bg-foreground text-background',
};

export function isDraftPending(
  d: Pick<SdrOutreachDraft, 'status'> | undefined,
) {
  return !!d && (d.status === 'queued' || d.status === 'running');
}

export function isDraftsKey(key: readonly unknown[]) {
  return String(key[0] ?? '').startsWith(DRAFTS_PREFIX);
}

export function httpStatus(err: unknown): number | undefined {
  return (err as { status?: number } | null)?.status;
}

export function offeringError(enabled: boolean, offering: string) {
  if (!enabled) return null;
  const n = offering.trim().length;
  if (n < OFFERING_MIN)
    return `Describe what you offer in at least ${OFFERING_MIN} characters.`;
  if (n > OFFERING_MAX)
    return `Keep the offering under ${OFFERING_MAX} characters.`;
  return null;
}

export interface DraftEdits {
  steps: SdrOutreachStep[];
  recipientIds: string[];
}

export function editsFrom(d: SdrOutreachDraft): DraftEdits {
  return {
    steps: d.steps.map((s) => ({ ...s })),
    recipientIds: [...d.recipientIds],
  };
}

function stepError(s: SdrOutreachStep, i: number) {
  const n = i + 1;
  if (!s.subject.trim()) return `Email ${n} needs a subject.`;
  if (s.subject.length > SUBJECT_MAX) return `Email ${n} subject is too long.`;
  if (!s.body.trim()) return `Email ${n} needs a body.`;
  if (s.body.length > BODY_MAX) return `Email ${n} body is too long.`;
  const ok =
    Number.isInteger(s.delayHours) &&
    s.delayHours >= 0 &&
    s.delayHours <= DELAY_MAX;
  if (!ok) return `Email ${n} delay must be 0 to ${DELAY_MAX} whole hours.`;
  return null;
}

export function editsError(e: DraftEdits): string | null {
  if (e.steps.length !== STEP_COUNT)
    return `Exactly ${STEP_COUNT} emails are required.`;
  if (e.recipientIds.length > MAX_RECIPIENTS)
    return `At most ${MAX_RECIPIENTS} recipients.`;
  if (e.steps.some((s) => s.subject !== e.steps[0].subject))
    return 'All three emails must share the first subject.';
  for (let i = 0; i < e.steps.length; i++) {
    const err = stepError(e.steps[i], i);
    if (err) return err;
  }
  return null;
}

export function sameEdits(a: DraftEdits, b: DraftEdits) {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Plain-text body edits drop the stale formatted copy so both stay equal. */
export function patchStep(
  s: SdrOutreachStep,
  patch: Partial<Pick<SdrOutreachStep, 'subject' | 'body' | 'delayHours'>>,
): SdrOutreachStep {
  const next = { ...s, ...patch };
  if (patch.body !== undefined && patch.body !== s.body) delete next.bodyHtml;
  return next;
}

export function hoursLabel(h: number) {
  if (h === 0) return 'immediately';
  if (h % 24 === 0) return `${h / 24} day${h === 24 ? '' : 's'}`;
  return `${h} hour${h === 1 ? '' : 's'}`;
}

export function cumulativeHours(steps: Pick<SdrOutreachStep, 'delayHours'>[]) {
  let t = 0;
  return steps.map((s) => (t += s.delayHours));
}

export function scheduleLabel(i: number, delay: number, cumulative: number) {
  if (i === 0)
    return delay === 0
      ? 'Target: right after enrollment'
      : `Target: ${hoursLabel(delay)} after enrollment`;
  return `Target: ${hoursLabel(delay)} after email ${i} (about ${hoursLabel(cumulative)} from enrollment)`;
}

/** HTTPS-only links without credentials; anything else renders as text. */
export function safeEvidenceUrl(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' || u.username || u.password) return null;
    return u.href;
  } catch {
    return null;
  }
}
