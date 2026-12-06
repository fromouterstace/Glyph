import { useState } from 'react';
import { Download, RefreshCw, X } from 'lucide-react';
import type { SalesforceCsvRepairReview } from '@workspace/api-client-react';
import type { CsvRepairWorkflow } from '@/hooks/csv-repair-types';
import type { CsvRepairProposal } from '@/lib/csv-repair';

type Finding = SalesforceCsvRepairReview['findings'][number];

const plural = (count: number) => (count === 1 ? '' : 's');

const busyCopy: Partial<Record<CsvRepairWorkflow['status'], string>> = {
  scanning: 'Scanning the CSV locally in your browser…',
  lookup: 'Looking up Lead IDs in Salesforce (read only)…',
  applying: 'Applying the approved fixes to the in-memory CSV…',
};

const findingTone: Record<Finding['status'], string> = {
  verified: 'border-accent-border bg-accent/35',
  proposed: 'border-primary/35 bg-primary/[0.035]',
  unresolved: 'border-destructive/40 bg-destructive/[0.04]',
  ambiguous: 'border-destructive/40 bg-destructive/[0.04]',
  ineligible: 'border-destructive/40 bg-destructive/[0.04]',
  conflict: 'border-destructive/40 bg-destructive/[0.04]',
};

const needsManualEdit = (status: Finding['status']) =>
  status !== 'verified' && status !== 'proposed';

function BusyStatus({ status }: { status: CsvRepairWorkflow['status'] }) {
  const text = busyCopy[status];
  if (!text) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="CSV repair progress"
      data-testid={`status-csv-repair-${status}`}
      className="flex items-center gap-3 border border-border bg-secondary/35 p-3 text-sm"
    >
      <span className="relative flex size-2.5">
        <span className="pulse-ring absolute inset-0 rounded-full bg-primary" />
        <span className="relative size-2.5 rounded-full bg-primary" />
      </span>
      {text}
    </div>
  );
}

function SectionLabel({ children }: { children: string }) {
  return (
    <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
      {children}
    </p>
  );
}

function LocalIssues({ issues }: { issues: string[] }) {
  if (!issues.length) return null;
  return (
    <div
      role="alert"
      aria-label="Local CSV issues"
      data-testid="list-csv-local-issues"
      className="border border-primary/35 bg-primary/[0.035] p-3"
    >
      <SectionLabel>{`Local check · ${issues.length} issue${plural(issues.length)}`}</SectionLabel>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
        {issues.map((issue, index) => (
          <li key={index} data-testid={`text-csv-issue-${index}`}>
            {issue}
          </li>
        ))}
      </ul>
    </div>
  );
}

function FindingRow({ finding }: { finding: Finding }) {
  return (
    <li
      className={`border p-3 text-sm ${findingTone[finding.status]}`}
      data-testid={`row-csv-finding-${finding.row}`}
    >
      <div className="flex flex-wrap items-baseline gap-2">
        <span className="font-mono text-xs">Row {finding.row}</span>
        <span
          className="font-mono text-[10px] uppercase tracking-[0.14em]"
          data-testid={`status-csv-finding-${finding.row}`}
        >
          {finding.status}
        </span>
      </div>
      <p className="mt-1">{finding.message}</p>
      {needsManualEdit(finding.status) && (
        <p className="mt-1 text-xs text-muted-foreground">
          No value is proposed. Download the current CSV, edit this row, then
          reupload it.
        </p>
      )}
    </li>
  );
}

function Findings({ review }: { review: SalesforceCsvRepairReview }) {
  if (!review.findings.length) return null;
  return (
    <div data-testid="list-csv-findings">
      <SectionLabel>Salesforce row findings</SectionLabel>
      <ul className="mt-2 space-y-2">
        {review.findings.map((finding) => (
          <FindingRow key={finding.row} finding={finding} />
        ))}
      </ul>
    </div>
  );
}

function Explanation({ review }: { review: SalesforceCsvRepairReview }) {
  const ok = review.explanationStatus === 'completed' && review.explanation;
  return (
    <div
      role="status"
      aria-label="Claude explanation"
      data-testid={`status-csv-explanation-${review.explanationStatus}`}
      className="border border-border bg-secondary/35 p-3 text-sm"
    >
      <SectionLabel>Claude explanation</SectionLabel>
      <p
        className={`mt-1 leading-relaxed ${ok ? '' : 'text-muted-foreground'}`}
      >
        {ok
          ? review.explanation
          : 'Explanation unavailable. The row findings above are still accurate; review them directly.'}
      </p>
    </div>
  );
}

function ValueCell({
  label,
  value,
  strike,
}: {
  label: string;
  value: string;
  strike?: boolean;
}) {
  return (
    <div className="min-w-0">
      <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
        {label}
      </p>
      <p
        className={`mt-0.5 break-all font-mono text-xs ${strike ? 'text-muted-foreground line-through' : 'font-medium'}`}
      >
        {value || '(empty)'}
      </p>
    </div>
  );
}

function ProposalRow({
  proposal,
  selected,
  disabled,
  onToggle,
}: {
  proposal: CsvRepairProposal;
  selected: boolean;
  disabled: boolean;
  onToggle: () => void;
}) {
  const where =
    proposal.kind === 'header'
      ? 'Header'
      : `Row ${proposal.row} · ${proposal.column}`;
  return (
    <li
      className={`border p-3 transition ${selected ? 'border-primary/45 bg-card' : 'border-border bg-secondary/25 opacity-75'}`}
      data-testid={`row-csv-proposal-${proposal.id}`}
    >
      <label className="flex cursor-pointer items-start gap-3">
        <input
          type="checkbox"
          checked={selected}
          disabled={disabled}
          onChange={onToggle}
          className="mt-1 accent-[hsl(var(--primary))]"
          data-testid={`checkbox-csv-fix-${proposal.id}`}
          aria-label={`${selected ? 'Reject' : 'Accept'} fix for ${where}`}
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap justify-between gap-2">
            <span className="text-sm font-semibold">{where}</span>
            <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
              {selected ? 'Accepted' : 'Rejected'}
            </span>
          </div>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <ValueCell
              label="Original"
              value={proposal.from}
              strike={selected}
            />
            <ValueCell label="New" value={proposal.to} />
          </div>
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
            {proposal.reason}
          </p>
        </div>
      </label>
    </li>
  );
}

function Proposals({
  workflow,
  disabled,
}: {
  workflow: CsvRepairWorkflow;
  disabled: boolean;
}) {
  if (!workflow.proposals.length) return null;
  return (
    <div data-testid="list-csv-proposals">
      <SectionLabel>{`Proposed changes · ${workflow.selectedFixes.length} of ${workflow.proposals.length} accepted`}</SectionLabel>
      <ul className="mt-2 space-y-2">
        {workflow.proposals.map((proposal) => (
          <ProposalRow
            key={proposal.id}
            proposal={proposal}
            selected={workflow.selectedFixes.includes(proposal.id)}
            disabled={disabled}
            onToggle={() => workflow.toggleFix(proposal.id)}
          />
        ))}
      </ul>
    </div>
  );
}

function Approval({
  workflow,
  disabled,
  revision,
}: {
  workflow: CsvRepairWorkflow;
  disabled: boolean;
  revision: number;
}) {
  const [approval, setApproval] = useState<string | null>(null);
  const confirmationKey = `${revision}:${workflow.selectedFixes.join(',')}`;
  const confirmed = approval === confirmationKey;
  const count = workflow.selectedFixes.length;
  if (!workflow.proposals.length) return null;
  return (
    <div className="border-t border-border pt-4">
      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          checked={confirmed}
          disabled={disabled || !count}
          onChange={(event) =>
            setApproval(event.target.checked ? confirmationKey : null)
          }
          className="mt-1 accent-[hsl(var(--primary))]"
          data-testid="checkbox-csv-approve"
        />
        <span>
          I reviewed the {count} accepted change{plural(count)}. Applying them
          only edits this CSV in browser memory; it does not enroll Leads, send
          email, change Salesforce or rewrite any email copy.
        </span>
      </label>
      <button
        type="button"
        disabled={disabled || !confirmed || !count}
        onClick={() => void workflow.approveSelected()}
        data-testid="button-csv-apply-fixes"
        className="mt-3 rounded-sm bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
      >
        Apply {count} accepted change{plural(count)}
      </button>
    </div>
  );
}

function Actions({
  workflow,
  disabled,
}: {
  workflow: CsvRepairWorkflow;
  disabled: boolean;
}) {
  const btn =
    'inline-flex items-center gap-2 rounded-sm border border-border px-3 py-2 text-sm font-semibold hover:bg-secondary disabled:opacity-50';
  return (
    <div className="flex flex-wrap gap-2">
      {workflow.scan && (
        <button
          type="button"
          className={btn}
          disabled={disabled}
          onClick={workflow.downloadCsv}
          data-testid="button-csv-download"
        >
          <Download className="size-4" /> Download current CSV
        </button>
      )}
      {(workflow.status === 'error' || workflow.review) && (
        <button
          type="button"
          className={btn}
          disabled={disabled}
          onClick={() => void workflow.retryLookup()}
          data-testid="button-csv-retry-lookup"
        >
          <RefreshCw className="size-4" /> Retry Salesforce lookup
        </button>
      )}
      <button
        type="button"
        className={btn}
        onClick={workflow.dismiss}
        data-testid="button-csv-dismiss"
      >
        <X className="size-4" /> Dismiss
      </button>
    </div>
  );
}

function ReadyNotice({ status }: { status: CsvRepairWorkflow['status'] }) {
  if (status !== 'ready') return null;
  return (
    <p
      role="status"
      data-testid="status-csv-repair-ready"
      className="border border-accent-border bg-accent/35 p-3 text-sm"
    >
      Accepted changes are applied to the CSV held in this browser tab. You can
      continue to create pending drafts, which still require review before any
      enrollment or sending.
    </p>
  );
}

export function CsvRepairReview({
  workflow,
  disabled = false,
}: {
  workflow: CsvRepairWorkflow;
  disabled?: boolean;
}) {
  if (workflow.status === 'idle') return null;
  const busy = disabled || Boolean(busyCopy[workflow.status]);
  return (
    <section
      className="rise space-y-4 border border-border bg-card p-4 sm:p-5"
      data-testid="section-csv-repair-review"
      aria-label="CSV repair review"
    >
      <div className="border-b border-border pb-3">
        <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-primary">
          CSV repair review
        </p>
        <h3 className="mt-1 font-display text-xl font-bold">
          See exactly what would change
        </h3>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          Your original upload stays in browser memory. Nothing changes until
          you approve it below.
        </p>
      </div>
      <BusyStatus status={workflow.status} />
      {workflow.error && (
        <p
          role="alert"
          data-testid="status-csv-repair-error"
          className="text-sm text-destructive"
        >
          {workflow.error}
        </p>
      )}
      <ReadyNotice status={workflow.status} />
      {workflow.scan && <LocalIssues issues={workflow.scan.issues} />}
      {workflow.review && <Findings review={workflow.review} />}
      {workflow.review && <Explanation review={workflow.review} />}
      <Proposals workflow={workflow} disabled={busy} />
      <Approval
        workflow={workflow}
        disabled={busy}
        revision={workflow.revision}
      />
      <Actions workflow={workflow} disabled={busy} />
    </section>
  );
}
