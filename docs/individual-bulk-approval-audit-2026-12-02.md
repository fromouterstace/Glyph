# Individual bulk approval: schedule rejection audit and handoff

**Recorded:** December 2, 2026, Pacific time; production reads at approximately
December 3, 2026, 01:06–01:07 UTC.

**Scope:** Audit the bulk-approval implementation and record why the user's
307-draft approval run stopped. This is a dated evidence snapshot, not
authorization to change schedules, approve drafts, or send mail.

## Exact reported result

The user supplied this result:

> Approved 0; already approved 0; not confirmed approved 307.
>
> Stopped at DeliOne: All send times must be in the future and in step order..
> Earlier approvals remain active. The failed request may have succeeded if its
> response was lost; refresh the queue before retrying. Nothing was automatically
> retried.

The run rejected its first candidate and stopped. It did not approve any of the
307 drafts. The wording about earlier approvals is generic, not evidence of
successful approvals in this run.

## Confirmed root cause

The active DeliOne draft was still `pending_review`, revision 2, in a completed
batch. Its saved timezone and schedule were:

| Field    | Saved value              |
| -------- | ------------------------ |
| Timezone | Asia/Hong_Kong           |
| Step 1   | December 3, 2026, 07:31  |
| Step 2   | December 6, 2026, 07:31  |
| Step 3   | December 11, 2026, 07:31 |

Step 1 resolves to **December 2, 2026, 23:31 UTC**, or **December 2 at
3:31 p.m. Pacific**. It had already elapsed when approval was attempted. The
dates are ordered, but the first instant is in the past.

The backend correctly rejects this schedule before inserting a sequence or
enrollment. It returns a handled HTTP 409 through `reviewedSchedules`.
This is a known validation rejection, not evidence of a lost response or an
uncertain Gmail send.

DeliOne's saved step-2/step-3 dates also differ from the user's earlier requested
December 7/December 9 dates. Do not treat dates entered in a form, a downloaded
CSV, or earlier chat instructions as proof that those dates were saved.

## Read-only production evidence

At 01:07 UTC:

| Unarchived pending drafts                   | Count |
| ------------------------------------------- | ----: |
| Total                                       |   307 |
| First scheduled instant already elapsed     |   221 |
| First scheduled instant still in the future |    86 |

The 86 are **not certified eligible**. Subsequent times, step ordering,
Salesforce eligibility, timezone consistency, mailbox authorization, duplicate
enrollments, and revisions can independently block approval. These figures are
time-sensitive; recompute before acting.

A separate aggregate at 01:06 UTC found 67 unarchived approved drafts linked to
active enrollments and active parent sequences. None were due then; none had a
stored enrollment error. Their earliest next send was December 3 at 06:31 UTC
(December 2 at 10:31 p.m. Pacific). These are separate from the 307 pending drafts,
not approvals produced by the failed run. Approval does not mean immediate send.

The reads used the supported production read-only database query interface.
Database-name classification returned `not-connected` for both `DATABASE_URL`
and `GLYPH_RUNTIME_DATABASE_URL` in workspace secrets, so it did not independently
establish runtime credential mapping. No credential values were accessed.
The returned pending count and DeliOne schedule agree with the user's reported
live queue/error.

## Implementation audit

### Preserved safeguards

- The browser loads every pending page before asking for explicit consent.
- Approval uses the existing per-draft endpoint with the displayed revision.
- Reviewer, owner, origin, Salesforce, mailbox, future-time and duplicate
  enrollment checks remain on the server.
- Requests run sequentially, stop on the first error and never retry
  automatically. Stopping or leaving the page prevents subsequent requests;
  an in-flight approval cannot be recalled.
- Past-schedule validation occurs before enrollment inserts, within the
  owner transaction. Do not weaken or remove this guard to clear the queue.

### Gaps in the delivered feature

1. **No schedule preflight before confirmation.** The snapshot retains ID,
   revision, company, recipient and step count, but drops schedule/timezone
   details. It can offer “approve 307” even when a known stale date will block
   the first approval. This was missed in the original implementation.
2. **Insufficient review information.** The bulk list does not show first-send
   date/time/timezone or explain that a date still in the future in Pacific time
   can already have elapsed in the lead's timezone.
3. **Misleading generic error guidance.** Every error gets the same lost-response
   warning. A definitive 409 schedule rejection should identify the failed step
   and its local and absolute times, rather than imply uncertain enrollment.
   Avoid the doubled punctuation shown in the supplied message.
4. **Coverage stopped short of this real case.** Bulk UI tests mock API responses
   and use empty objects for step fixtures. They cover consent, paging, exact
   revisions, Preview denial, stop/no-retry, partial outcomes and navigation,
   but do not exercise lead-local stale schedule detection or this timezone
   boundary through the bulk flow.

## Where to resume

- [Bulk queue/snapshot service](../artifacts/glyph/src/lib/individual-bulk-approval.ts)
- [Bulk action state and progress](../artifacts/glyph/src/hooks/use-individual-bulk-approval.ts)
- [Bulk review and result UI](../artifacts/glyph/src/components/individual-bulk-approval.tsx)
- [Individual review page](../artifacts/glyph/src/pages/sequences-individual.tsx)
- [Server approval and transaction](../artifacts/api-server/src/lib/individual-sequence-review.ts)
- [Authoritative timezone/schedule conversion](../artifacts/api-server/src/lib/individual-sequence-schedule.ts)
- [Existing whole-pending-queue schedule save](../artifacts/api-server/src/lib/individual-sequence-bulk-schedule.ts)
- [Bulk approval UI/service tests](../artifacts/glyph/tests/individual-bulk-approval.test.tsx)
- [Individual sequence integration suite](../scripts/tests/individual-sequences.integration.test.mjs)
- [Required suite inventory](../scripts/lib/composer-test-inventory.mjs)
- [Individual sequence contract](individual-sequences.md)
- [Testing policy](testing-canon.md)

## Recommended correction, not implemented by this audit

1. Add an owner/reviewer-scoped, read-only schedule preflight and show all known
   schedule blockers before consent. Use the authoritative conversion rules;
   do not duplicate a simplified browser-only timezone calculation.
2. Show lead-local date, time, timezone and the affected step. Distinguish
   “pending,” “schedule valid,” “approved,” “scheduled,” “due,” and “held.”
   Revalidate when confirming because time/revisions can change after preflight.
3. Let the reviewer explicitly choose and save replacement future dates using
   the existing atomic pending-only scheduling action. Warn about cross-zone
   elapsed times and reset/reload the approval snapshot after any schedule save.
   Do not silently move dates or enroll only a subset without informed consent.
4. Classify definitive validation failures separately from ambiguous transport
   failures. Preserve no-retry behavior, revision checks, reply suppression,
   approved snapshots, one-per-minute pacing, and the rolling 300-send limit.
5. Add regressions using the exact DeliOne boundary, all 307-style multi-page
   mixed schedules, non-first-step ordering failures, a schedule that expires
   between review and confirmation, revision changes, and no enrollment on
   validation failure. Keep required-runner inventory and 50/100/150/200-line
   test-body budgets; no live emails for verification.

The next engineer must recheck live state, obtain explicit replacement dates
and save/approval authorization, and retain normal Publish boundaries. The
user requested an audit/handoff here, not execution of this correction.

## Verification and limits

Before this incident, the completed implementation passed `pnpm check`,
29 individual-sequence integration tests, and production artifact builds.
Those checks did **not** establish bulk readiness for the actual live schedules;
the earlier completion report should not be interpreted as doing so.

For this audit, code paths and existing tests were inspected and the dated
production aggregates above were read. No production writes, approvals, test
sends, rescheduling, application-code changes, or publishing were performed.
The separate production-telemetry investigation was stopped and cancelled;
no completed runtime-log diagnosis is claimed. The user-supplied error,
server path and database schedule are sufficient to explain this rejection.
