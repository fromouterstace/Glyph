import type { ReactNode } from 'react';
import {
  STATUS_LABEL,
  STATUS_TONE,
  type DraftStatus,
} from '@/lib/sdr-outreach';
import { cn } from '@/lib/utils';

export const BTN =
  'inline-flex items-center gap-1 rounded-sm border border-border px-2.5 py-1 text-xs hover:border-foreground/40 disabled:opacity-40';
export const PRIMARY =
  'inline-flex items-center gap-1 rounded-sm bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-40';
export const INK =
  'inline-flex items-center gap-1 rounded-sm bg-foreground px-3 py-1.5 text-xs font-semibold text-background disabled:opacity-40';
export const FIELD =
  'w-full rounded-sm border border-input bg-background px-2.5 py-1.5 text-sm outline-none focus-visible:border-primary disabled:opacity-60';
export const KICKER =
  'font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground';

export function DraftStatusTag({
  status,
  testId,
}: {
  status: DraftStatus;
  testId?: string;
}) {
  const live = status === 'queued' || status === 'running';
  return (
    <span
      data-testid={testId}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-sm border px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider',
        STATUS_TONE[status],
      )}
    >
      {live && (
        <span className="relative inline-flex size-1.5">
          <span className="pulse-ring absolute inset-0 rounded-full bg-primary" />
          <span className="relative size-1.5 rounded-full bg-primary" />
        </span>
      )}
      {STATUS_LABEL[status]}
    </span>
  );
}

export function Alert({
  children,
  testId,
}: {
  children: ReactNode;
  testId: string;
}) {
  return (
    <p
      role="alert"
      data-testid={testId}
      className="border-l-2 border-destructive bg-destructive/5 px-3 py-2 text-xs text-destructive"
    >
      {children}
    </p>
  );
}

export function Confirm({
  checked,
  onChange,
  testId,
  children,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  testId: string;
  children: ReactNode;
}) {
  return (
    <label className="flex items-start gap-2 text-xs leading-relaxed">
      <input
        type="checkbox"
        data-testid={testId}
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 accent-[hsl(var(--primary))]"
      />
      <span>{children}</span>
    </label>
  );
}

export function StageNumber({ n, done }: { n: number; done?: boolean }) {
  return (
    <span
      className={cn(
        'grid size-5 shrink-0 place-items-center rounded-[2px] font-mono text-[10px] font-medium',
        done
          ? 'bg-foreground text-background'
          : 'border border-border text-muted-foreground',
      )}
    >
      {n}
    </span>
  );
}
