import type { SalesforceLead } from '@workspace/api-client-react';

export function LeadOption({
  lead,
  checked,
  disabled,
  onToggle,
}: {
  lead: SalesforceLead;
  checked: boolean;
  disabled: boolean;
  onToggle: () => void;
}) {
  const displayName =
    lead.displayName ||
    [lead.firstName, lead.lastName].filter(Boolean).join(' ') ||
    'Unnamed Lead';
  return (
    <li
      className={`flex items-start gap-3 px-2 py-3 ${lead.disabledReason ? 'opacity-60' : ''}`}
      data-testid={`row-salesforce-lead-${lead.id}`}
    >
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={onToggle}
        aria-label={`Select ${lead.email || displayName}`}
        data-testid={`checkbox-salesforce-lead-${lead.id}`}
        className="mt-1 size-4 shrink-0 accent-primary disabled:cursor-not-allowed"
      />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
          <span
            className="truncate text-sm font-semibold"
            data-testid={`text-salesforce-lead-name-${lead.id}`}
          >
            {displayName}
          </span>
          <span className="break-all text-xs text-muted-foreground">
            {lead.email || 'No email'}
          </span>
        </span>
        <span className="mt-0.5 block truncate text-xs text-muted-foreground">
          {lead.company || 'No company listed'}
        </span>
        {lead.disabledReason && (
          <span
            className="mt-1 block text-xs text-destructive"
            data-testid={`status-salesforce-lead-disabled-${lead.id}`}
          >
            {lead.disabledReason}
          </span>
        )}
      </span>
    </li>
  );
}
