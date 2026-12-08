# Phase 5 — Individual draft review boundaries

**Date:** 2026-12-08  
**Scope:** Separate individual draft-review state and presentation while keeping
reviewer authorization, exact-revision approval, and existing scheduling and
outreach behavior unchanged.

## Changes

- Moved the individual review session into a controller hook. It owns the local
  edits, saved revision, consent, error/status state, draft save, approval
  mutation, and the existing query-cache updates.
- Split the review display into research and identity/timezone panels, a
  schedule/copy step editor, and separate approval controls and status messages.
  The main review component now composes those focused views.
- Moved Preview-origin detection into the shared tracking-origin library so the
  review hook does not depend on another component. Existing report-enrollment
  imports retain their compatibility export.
- Kept the bulk-approval controller and sequential approval policy, the
  whole-queue snapshot, and the bulk-schedule and step-two scheduling workflows
  in their existing ownership boundaries.

## Preserved behavior

- Refetches of the same draft preserve local edits. A different draft identity
  resets its editor and consent. A newer saved revision is shown automatically
  only when local work is clean; dirty edits remain visible and stale revisions
  cannot be approved.
- Saving validates the full schedule and submits the exact saved revision.
  Editing clears permission consent. Approval still requires the designated
  reviewer, a completed batch, a current revision, explicit contact permission,
  and the published app; Preview remains read/edit-only.
- The selected Salesforce Lead, batch/source identity, local schedule, resolved
  timezone display, and existing date/time rules remain unchanged. The server
  continues to perform independent current Salesforce, mailbox, revision, and
  enrollment checks.
- Bulk approval still operates on the displayed full-queue snapshot, attempts
  drafts sequentially once, reports partial outcomes, and stops later requests
  on cancel, stop, or page exit. Uncertain requests are not replayed
  automatically.
- Bulk schedule saves, CSV staging/repair, and editing remain separate from
  approval or sending. No API, database, permission, or provider contract
  changed.

## Validation

- Focused regression run: **61 tests passed** across nine Salesforce report and
  individual-review suites, including review, bulk approval, timezone editing,
  import, archive, and scheduling flows.
- Full workspace `pnpm check`: passed, including **420 Glyph UI tests**,
  **147 contract tests**, **30 quality-gate tests**, typecheck, lint, formatting,
  source structure, and extension parity.
- The scripts unit runner passed **792 tests** and its **100% function-coverage**
  threshold, including direct published/Preview/local-origin checks.
- Production artifact build passed. The initial app graph was **518/600 KiB**,
  Emails **30/120 KiB**, Emails first load **585/700 KiB**, and composer
  **17/520 KiB**. The packaged extension matched all 16 reviewed source files;
  production asset and HTTP checks passed.

## Evidence limits

The tests use isolated data and mocked providers. No live Salesforce browser
session, provider write, approval, or email send was performed.
