import { Link } from 'wouter';
import { isPreview } from '@/components/salesforce-report-enrollment-state';
import { useIndividualBulkApproval } from '@/hooks/use-individual-bulk-approval';
import { errorText } from '@/lib/glyph';
import { approvalOutcomeUncertain } from '@/lib/individual-bulk-approval';

type ApprovalState = ReturnType<typeof useIndividualBulkApproval>;

function ApprovalOutcome({ result }: Pick<ApprovalState, 'result'>) {
  if (!result) return null;
  return (
    <div role="status" className="space-y-1 text-xs">
      <p>
        Approved {result.approved}; already approved {result.alreadyApproved};
        failed or unconfirmed {result.failures.length}; not attempted{' '}
        {result.remaining}.
      </p>
      {result.failures.length > 0 && (
        <div className="space-y-2">
          <p role="alert">
            Some drafts could not be confirmed approved. Other drafts were still
            attempted unless you stopped the run. Completed approvals remain
            active. No failed request was automatically retried.
          </p>
          <ul
            aria-label="Approval issues"
            className="max-h-64 space-y-2 overflow-auto"
          >
            {result.failures.map(({ candidate, error }) => (
              <li key={candidate.id}>
                <Link
                  href={`/sequences/individual?draft=${encodeURIComponent(candidate.id)}`}
                  className="underline"
                >
                  {candidate.company} — {candidate.email}
                </Link>
                : {errorText(error)}
                {approvalOutcomeUncertain(error) && (
                  <span>
                    {' '}
                    This request may have succeeded if its response was lost.
                    Refresh the queue before trying this draft again.
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {result.remaining > 0 && (
        <p>Stopped. Completed approvals remain active.</p>
      )}
    </div>
  );
}

function ApprovalSnapshot({
  state,
  preview,
}: {
  state: ApprovalState;
  preview: boolean;
}) {
  const { candidates, busy } = state;
  if (!candidates) return null;
  return (
    <div className="space-y-3">
      <p className="text-sm font-medium">
        {candidates.length} pending drafts,{' '}
        {candidates.reduce((sum, row) => sum + row.stepCount, 0)} email steps
      </p>
      <ul className="max-h-48 space-y-1 overflow-auto text-xs">
        {candidates.map((row) => (
          <li key={row.id}>
            {busy ? (
              <span>
                {row.company} — {row.email}
              </span>
            ) : (
              <Link
                href={`/sequences/individual?draft=${encodeURIComponent(row.id)}`}
                className="underline"
                onClick={state.cancel}
              >
                {row.company} — {row.email}
              </Link>
            )}{' '}
            · revision {row.revision} · {row.stepCount} steps
          </li>
        ))}
      </ul>
      <label className="flex items-start gap-2 text-xs">
        <input
          type="checkbox"
          checked={state.consent}
          disabled={!!busy || !candidates.length}
          onChange={(event) => state.setConsent(event.target.checked)}
        />
        I reviewed the saved copy and schedules, have permission to contact all
        listed leads, and authorize automatic sending.
      </label>
      <button
        type="button"
        disabled={preview || !!busy || !state.consent || !candidates.length}
        onClick={() => {
          if (!preview) void state.approve();
        }}
        className="rounded-sm bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50"
      >
        Approve {candidates.length} drafts and activate sending
      </button>
      {!busy && (
        <button type="button" onClick={state.cancel} className="px-3 text-xs">
          Cancel
        </button>
      )}
    </div>
  );
}

export function IndividualBulkApproval() {
  const state = useIndividualBulkApproval();
  const preview = isPreview();
  const { candidates, busy, result } = state;
  return (
    <section className="space-y-3 border border-primary/40 bg-card p-4">
      <h2 className="text-sm font-semibold">
        Bulk approve individual sequences
      </h2>
      <p className="text-xs text-muted-foreground">
        Approves the saved copy and schedules for all pending drafts across
        every queue page. Unsaved edits and downloaded CSV revisions are not
        included. Approval creates active enrollments: emails may send
        automatically as their scheduled times arrive, subject to sending limits
        and reply stops. A failed draft does not block the rest; each draft is
        attempted once and any issues are listed afterward.
      </p>
      {preview && (
        <p className="text-xs text-muted-foreground">
          Preview cannot approve or send. Use this action in the published app.
        </p>
      )}
      {state.problem && <p role="alert">{state.problem}</p>}
      <ApprovalOutcome result={result} />
      <ApprovalSnapshot state={state} preview={preview} />
      {busy === 'approving' ? (
        <div className="flex items-center gap-3 text-xs">
          <p role="status">
            Processed {state.completed} of {candidates?.length}.
          </p>
          <button type="button" onClick={state.stop} className="underline">
            Stop after current approval
          </button>
          <p>Keep this page open. An in-flight approval cannot be recalled.</p>
        </div>
      ) : (
        !candidates && (
          <button
            type="button"
            disabled={preview || !!busy}
            onClick={() => {
              if (!preview) void state.prepare();
            }}
            className="border border-border px-3 py-2 text-xs font-medium disabled:opacity-50"
          >
            {busy === 'loading'
              ? 'Loading all pending drafts…'
              : 'Review all pending for approval'}
          </button>
        )
      )}
    </section>
  );
}
