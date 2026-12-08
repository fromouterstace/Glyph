import { formatDistanceToNowStrict, format } from 'date-fns';

export function ago(iso: string | null | undefined) {
  if (!iso) return '—';
  return formatDistanceToNowStrict(new Date(iso), { addSuffix: true });
}

export function stamp(iso: string | null | undefined) {
  if (!iso) return '—';
  return format(new Date(iso), 'MMM d, HH:mm');
}

export function pct(n: number) {
  return `${n.toFixed(1)}%`;
}

export function initials(name: string, email: string) {
  const s = (name || email || '?').trim();
  const p = s.split(/[\s@.]+/).filter(Boolean);
  return ((p[0]?.[0] ?? '') + (p[1]?.[0] ?? '')).toUpperCase() || '?';
}
