import type {
  IndividualDraft,
  IndividualDraftStep,
} from '@workspace/api-client-react';

export const DEFAULT_SEND_TIME = '07:31';

export function safeHttps(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' || u.username || u.password) return null;
    return u.toString();
  } catch {
    return null;
  }
}

export function sameSteps(a: IndividualDraftStep[], b: IndividualDraftStep[]) {
  return (
    a.length === b.length &&
    a.every(
      (s, i) =>
        s.subject === b[i].subject &&
        s.body === b[i].body &&
        s.sendDate === b[i].sendDate &&
        s.sendTime === b[i].sendTime,
    )
  );
}

export function stepProblem(steps: IndividualDraftStep[]): string | null {
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    const n = i + 1;
    if (!s.subject.trim()) return `Step ${n} needs a subject.`;
    if (!s.body.trim()) return `Step ${n} needs a body.`;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s.sendDate))
      return `Step ${n} needs a send date.`;
    if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(s.sendTime))
      return `Step ${n} needs a send time.`;
    if (
      i > 0 &&
      `${s.sendDate}T${s.sendTime}` <=
        `${steps[i - 1].sendDate}T${steps[i - 1].sendTime}`
    )
      return `Step ${n} must send after step ${i}.`;
  }
  return null;
}

export function zoneLabel(
  d: Pick<IndividualDraft, 'timeZone' | 'timeZoneSource'>,
) {
  return d.timeZoneSource === 'fallback'
    ? 'PST, fixed UTC-08 (fallback)'
    : d.timeZone;
}

export function clock(t: string) {
  const [h, m] = t.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return t;
  const ap = h < 12 ? 'a.m.' : 'p.m.';
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${ap}`;
}

export function fullName(
  d: Pick<IndividualDraft, 'firstName' | 'lastName' | 'email'>,
) {
  return `${d.firstName} ${d.lastName}`.trim() || d.email;
}

export function isForbidden(err: unknown) {
  return (err as { status?: number } | null)?.status === 403;
}

const FAILED = new Set(['failed', 'uncertain']);
export function notificationState(n: {
  status: string;
  lastError: string | null;
}): 'failed' | 'pending' | 'sent' {
  if (FAILED.has(n.status) || n.lastError) return 'failed';
  return n.status === 'sent' ? 'sent' : 'pending';
}
