import type { ReactNode } from 'react';
import { Link } from 'wouter';
import { X } from 'lucide-react';
import type { SalesforceCrmRecord } from '@workspace/api-client-react';
import { ago, formatAmount, formatCalendarDay } from '@/lib/salesforce-crm';

function Flags({ r }: { r: SalesforceCrmRecord }) {
  const flags: string[] = [];
  if (r.converted) flags.push('Converted');
  if (r.optedOut) flags.push('Email opt-out');
  if (!r.email && r.objectType === 'Lead') flags.push('No email');
  if (!flags.length) return null;
  return (
    <span className="mt-0.5 flex flex-wrap gap-1">
      {flags.map((f) => (
        <span
          key={f}
          className="border border-border px-1 font-mono text-[9px] uppercase tracking-wider text-muted-foreground"
        >
          {f}
        </span>
      ))}
    </span>
  );
}

export function SalesforceRow({
  r,
  active,
  onPick,
}: {
  r: SalesforceCrmRecord;
  active: boolean;
  onPick: () => void;
}) {
  const amount = formatAmount(r.amount, r.currency);
  const close = formatCalendarDay(r.closeDate);
  const sub = [r.email, r.company].filter(Boolean).join(' · ');
  return (
    <li>
      <button
        type="button"
        onClick={onPick}
        aria-pressed={active}
        data-testid={`row-sf-${r.id}`}
        className={`grid w-full grid-cols-[1fr_auto] items-center gap-3 px-4 py-2.5 text-left hover:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring md:grid-cols-[1.4fr_1.1fr_0.9fr] ${active ? 'bg-secondary' : ''}`}
      >
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium">
            {r.name || r.id}
          </span>
          <span className="block truncate text-xs text-muted-foreground">
            {sub || (r.objectType === 'Opportunity' ? 'Account only' : '')}
          </span>
          <Flags r={r} />
        </span>
        <span className="flex min-w-0 flex-col">
          <span
            className="truncate text-sm"
            data-testid={`text-sf-stage-${r.id}`}
          >
            {r.stage ?? 'Not set'}
          </span>
          <span className="font-mono text-[10px] uppercase text-muted-foreground">
            Salesforce stage
          </span>
        </span>
        <span className="hidden text-right font-mono text-[11px] text-muted-foreground md:block">
          {r.objectType === 'Opportunity' ? (
            <>
              <span
                className="block text-foreground"
                data-testid={`text-sf-amount-${r.id}`}
              >
                {amount ?? 'No amount'}
              </span>
              <span data-testid={`text-sf-close-${r.id}`}>
                {close ? `Close ${close}` : 'No close date'}
              </span>
            </>
          ) : (
            <span>
              {ago(r.modifiedAt) ? `Edited ${ago(r.modifiedAt)}` : ''}
            </span>
          )}
        </span>
      </button>
    </li>
  );
}

function Field({ k, v, id }: { k: string; v: ReactNode; id?: string }) {
  return (
    <>
      <dt className="text-muted-foreground">{k}</dt>
      <dd className="min-w-0 break-words text-foreground" data-testid={id}>
        {v}
      </dd>
    </>
  );
}

export function SalesforceDetail({
  r,
  onClose,
}: {
  r: SalesforceCrmRecord;
  onClose: () => void;
}) {
  const yesNo = (b: boolean | null) =>
    b === null ? 'Not synced' : b ? 'Yes' : 'No';
  return (
    <section
      className="space-y-3 border border-border bg-card p-4"
      data-testid="panel-sf-record"
      aria-label={`Salesforce ${r.objectType} ${r.name}`}
    >
      <header className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-primary">
            Salesforce {r.objectType}
          </div>
          <h2 className="font-display truncate text-lg font-bold">
            {r.name || r.id}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close record"
          data-testid="button-sf-close"
          className="rounded-sm p-1 text-muted-foreground hover:bg-secondary"
        >
          <X className="size-4" />
        </button>
      </header>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 font-mono text-[11px]">
        <Field
          k="Salesforce stage"
          v={r.stage ?? 'Not set'}
          id="text-sf-detail-stage"
        />
        <Field k="Email" v={r.email ?? 'None'} />
        <Field
          k={r.objectType === 'Lead' ? 'Company' : 'Account'}
          v={r.company ?? 'None'}
        />
        {r.objectType === 'Opportunity' && <OpportunityFields r={r} />}
        {r.objectType === 'Lead' && (
          <>
            <Field k="Converted" v={yesNo(r.converted)} />
            <Field k="Email opt-out" v={yesNo(r.optedOut)} />
          </>
        )}
        <Field k="Modified" v={ago(r.modifiedAt) ?? 'Unknown'} />
        <Field k="Mirrored" v={ago(r.syncedAt) ?? r.syncedAt} />
        <Field k="Record ID" v={r.id} />
      </dl>
      <p
        className="border-t border-border pt-3 text-xs text-muted-foreground"
        data-testid="text-sf-readonly"
      >
        Read-only mirror, shared with everyone signed in. Glyph never edits
        Salesforce, and syncing sends nothing. To email Salesforce leads, use
        the Salesforce picker on a{' '}
        <Link
          href="/sequences"
          className="text-primary underline-offset-4 hover:underline"
        >
          sequence
        </Link>
        , which checks consent and eligibility first.
      </p>
    </section>
  );
}

function OpportunityFields({ r }: { r: SalesforceCrmRecord }) {
  return (
    <>
      <Field
        k="Amount"
        v={formatAmount(r.amount, r.currency) ?? 'None'}
        id="text-sf-detail-amount"
      />
      <Field k="Currency" v={r.currency ?? 'Not synced'} />
      <Field k="Close date" v={formatCalendarDay(r.closeDate) ?? 'None'} />
    </>
  );
}
