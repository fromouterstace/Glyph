import { Link } from 'wouter';
import { ArrowUpRight, Check, Lock } from 'lucide-react';
import type { IndividualDraft } from '@workspace/api-client-react';
import { stamp } from '@/lib/glyph';

export function ReviewMessages({
  problem,
  note,
}: {
  problem: string | null;
  note: string | null;
}) {
  return (
    <>
      {problem && (
        <p
          role="alert"
          className="text-xs text-destructive"
          data-testid="text-review-error"
        >
          {problem}
        </p>
      )}
      {note && (
        <p
          role="status"
          className="text-xs text-[hsl(176_45%_28%)]"
          data-testid="text-review-note"
        >
          {note}
        </p>
      )}
    </>
  );
}

export function ApprovedNotice({ draft }: { draft: IndividualDraft }) {
  return (
    <div
      className="flex flex-wrap items-center gap-3 border border-[hsl(176_45%_32%/0.4)] bg-accent/50 p-4 text-sm"
      data-testid="state-approved"
    >
      <Lock className="size-4" />
      <span>Approved {stamp(draft.approvedAt)}. This copy is read-only.</span>
      {draft.sequenceId && (
        <Link
          href={`/sequences/${draft.sequenceId}`}
          data-testid="link-approved-sequence"
          className="ml-auto inline-flex items-center gap-1 font-semibold text-primary hover:underline"
        >
          Open sequence <ArrowUpRight className="size-3.5" />
        </Link>
      )}
    </div>
  );
}

export function ApprovalBar({
  name,
  revision,
  consent,
  setConsent,
  dirty,
  busy,
  saving,
  approving,
  blocker,
  onSave,
  onApprove,
}: {
  name: string;
  revision: number;
  consent: boolean;
  setConsent: (value: boolean) => void;
  dirty: boolean;
  busy: boolean;
  saving: boolean;
  approving: boolean;
  blocker: string | null;
  onSave: () => void;
  onApprove: () => void;
}) {
  return (
    <div className="sticky bottom-0 space-y-3 border border-border bg-card/95 p-4 backdrop-blur">
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          checked={consent}
          disabled={dirty || busy}
          onChange={(event) => setConsent(event.target.checked)}
          data-testid="checkbox-permission"
          className="mt-1 accent-[hsl(var(--primary))]"
        />
        <span>
          I have permission to email {name} and approve saved revision{' '}
          {revision} exactly as shown.
        </span>
      </label>
      {blocker && (
        <p
          className="text-xs text-muted-foreground"
          data-testid="text-approval-blocker"
        >
          {blocker}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onSave}
          disabled={!dirty || busy}
          data-testid="button-save-draft"
          className="rounded-sm border border-border px-4 py-2 text-sm font-medium hover:border-foreground/40 disabled:opacity-50"
        >
          {saveLabel(saving, dirty)}
        </button>
        <button
          type="button"
          onClick={onApprove}
          disabled={!!blocker || busy}
          data-testid="button-approve-draft"
          className="inline-flex items-center gap-1.5 rounded-sm bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
        >
          <Check className="size-4" />{' '}
          {approving ? 'Approving' : `Approve revision ${revision}`}
        </button>
      </div>
    </div>
  );
}

function saveLabel(saving: boolean, dirty: boolean) {
  if (saving) return 'Saving';
  return dirty ? 'Save edits' : 'Saved';
}
