# Phase 5 — Audience and enrollment boundaries

**Date:** 2026-12-08  
**Scope:** Separate audience selection policy and controller state from the
Salesforce picker, report-enrollment, and sequence-creation views. Preserve the
distinct workflows and their existing authorization, eligibility, paging, and
selection limits.

## Changes

- Moved shared audience identity, scope fencing, selection merging/toggling, and
  canonical Salesforce record-ID comparison into a dependency-light policy
  module.
- Extracted the Salesforce Lead picker controller, keeping its view markup,
  administrator gate, search behavior, 25-row paging, and 50-Lead enrollment
  batch limit unchanged.
- Split Salesforce report enrollment into a controller hook and pure report
  selection policy for report identity, page matching, and eligible IDs. Kept
  the old state-module exports as compatibility re-exports for existing views.
- Extracted sequence-creation audience selection state into its own hook. The
  wizard still uses Leads only and retains separate 50-Lead group and 200-Lead
  individualized limits.

## Preserved behavior

- Existing report enrollment still supports its existing Lead/Contact behavior
  and 2,000-record selection bound. Selection remains fenced by the report
  membership fingerprint and Salesforce organization.
- Partial report results remain blocked. Fresh server-side membership,
  eligibility, and opt-out checks remain authoritative at enrollment.
- The report flow retains its own administrator and explicit-permission gates;
  Preview still cannot enroll. The sequence-creation and direct Lead-picker
  flows keep their separate permissions and limits.
- Page selection remains cross-page where it was supported. Salesforce IDs
  compare canonically across 15- and 18-character forms only in report
  selection; other selection flows keep exact-ID matching.
- Search, account, organization, report-fingerprint, and copy-review
  invalidation behavior remains covered by the existing UI tests.
- No API/OpenAPI, database, auth, enrollment permission, or Salesforce provider
  contract changed. No live Salesforce call, provider write, or email send was
  performed.

## Validation

- Focused tests: **40 passed** across audience policy, Lead picker, report
  enrollment, and sequence-creation wizard suites.
- Full workspace `pnpm check`: passed, including **420 Glyph UI tests**,
  **147 contract tests**, **30 quality-gate tests**, lint, formatting, typecheck,
  source structure, and extension parity.
- `pnpm check:docs` after the final roadmap and evidence updates: passed,
  validating 74 maintained files and 299 local links.
- Production artifact build: passed. Lazy-route checks remain within their
  existing budgets; the initial app graph was **518/600 KiB**, the Emails route
  **30/120 KiB**, Emails first load **585/700 KiB**, and composer **17/520 KiB**.
  The packaged extension matched all 16 reviewed source files.

## Evidence limits

These checks establish local behavior and build integrity. They do not exercise
a live Salesforce connection or constitute signed-in browser acceptance against
Salesforce.
