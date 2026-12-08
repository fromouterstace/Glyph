# Phase 5 — Composer controller and presentation

**Date:** 2026-12-08  
**Scope:** Secondary web composer state ownership and presentation boundaries

## Changes

- Moved compose-session state and actions into a focused hook. It retains draft
  initialization, recipient-role validation, save and send mutations,
  confirmation invalidation, Salesforce-field insertion, calendar insertion,
  and attachment cleanup state.
- Kept the session keyed by signed-in account and message identity. Query
  refreshes do not reset edits; reopening or changing identity still resets the
  session.
- Extracted the send-review summary and shared row presentation into a focused
  component module. Kept the existing `ComposeDialog` props export available.
- Moved message-length policy and insertion data types into the composer form
  module, so the controller does not import UI components for shared logic.
- Moved unused-attachment cleanup into a library module and retained the prior
  component export for compatibility. Cleanup still treats missing or already
  attached files as resolved and reports other failures without exposing
  private file data.
- Left API contracts, database behavior, attachment generation pinning,
  recipient roles, explicit send confirmation, and uncertain-send handling
  unchanged.

## Validation

- Focused compose, attachment, and delivery UI suites passed: 39 tests.
- Rich-composer persistence integration suite passed: 13 tests, including
  attachment-generation protection.
- Glyph TypeScript check, ESLint, and Prettier checks passed.
- The full `pnpm check` passed, including 790 unit tests, 147 contract tests,
  417 Glyph UI tests, and 30 quality-gate tests. The updated documentation gate
  passed separately.
- Production artifact build, extension source-parity check, and production web
  HTTP gate passed. Route budgets remained intact: initial JavaScript 518/600
  KiB, Emails route 30/120 KiB, Emails first-load graph 585/700 KiB, and the
  deferred composer 17/520 KiB.

## Limits

- This delivery does not change Gmail's native compose or Send flow and does not
  perform live Gmail sends.
- Audience/enrollment, individual review, rich-editor, and calendar
  extractions remain separate Phase 5 deliveries.
