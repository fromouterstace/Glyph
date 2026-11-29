import type { SdrRun, SdrSkill } from '@workspace/api-client-react';

export const PROMPT_MIN = 10;
export const PROMPT_MAX = 12000;
export const SDR_POLL_MS = 5000;

export const PLUGIN_LABEL: Record<SdrSkill['plugin'], string> = {
  sales: 'Sales',
  marketing: 'Marketing',
  'small-business': 'Small business',
};

export function isPending(run: Pick<SdrRun, 'status'> | null | undefined) {
  return !!run && (run.status === 'queued' || run.status === 'running');
}

export function filterSkills(
  skills: SdrSkill[],
  plugin: SdrSkill['plugin'] | 'all',
  term: string,
) {
  const t = term.trim().toLowerCase();
  return skills.filter(
    (s) =>
      (plugin === 'all' || s.plugin === plugin) &&
      (!t ||
        s.name.toLowerCase().includes(t) ||
        s.id.toLowerCase().includes(t) ||
        s.description.toLowerCase().includes(t)),
  );
}

/** Only http(s) URLs from the server catalog are rendered as links. */
export function safeSourceUrl(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null;
  } catch {
    return null;
  }
}

export function normalizeDomain(raw: string) {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '');
}

export function inputFingerprint(
  skillId: string,
  prompt: string,
  domain: string,
) {
  return JSON.stringify([skillId, prompt, normalizeDomain(domain)]);
}

/** Network failures and 5xx responses may have queued a run server-side. */
export function isAmbiguousFailure(err: unknown) {
  const status = (err as { status?: number } | null)?.status;
  return status === undefined || status === 0 || status >= 500;
}

export function newRequestKey() {
  return crypto.randomUUID();
}
