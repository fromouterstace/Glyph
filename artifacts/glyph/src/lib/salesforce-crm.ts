import { formatDistanceToNowStrict } from 'date-fns';
import type { ListSalesforceCrmRecordsParams } from '@workspace/api-client-react';
import type { CrmSection } from '@/lib/crm';

export type CrmSource = 'salesforce' | 'glyph';

export function sfParams(
  section: CrmSection,
  offset: number,
  search: string,
  stage: string,
): ListSalesforceCrmRecordsParams {
  const p: ListSalesforceCrmRecordsParams = { section, offset };
  if (search) p.search = search;
  if (stage) p.stage = stage;
  return p;
}

/** Amount as Salesforce stored it. Zero is a real value; no currency is ever assumed. */
export function formatAmount(
  amount: string | null,
  currency: string | null,
): string | null {
  if (amount === null || amount.trim() === '') return null;
  const n = Number(amount);
  if (!Number.isFinite(n)) return amount;
  if (currency) {
    try {
      return new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency,
        currencyDisplay: 'code',
      }).format(n);
    } catch {
      return `${n.toLocaleString('en-US')} ${currency}`;
    }
  }
  return n.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/** Calendar day exactly as Salesforce stored it; never passes through a timezone. */
export function formatCalendarDay(day: string | null): string | null {
  if (!day) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return day;
  const month = MONTHS[Number(m[2]) - 1];
  return month ? `${month} ${Number(m[3])}, ${m[1]}` : day;
}

export function ago(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return formatDistanceToNowStrict(d, { addSuffix: true });
}
