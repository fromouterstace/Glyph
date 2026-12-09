# Phase 5 — Calendar interface boundaries

**Date:** 2026-12-08  
**Scope:** Separate calendar authorization/settings, availability selection, and
public booking state from their presentation without changing provider or API
contracts.

## Changes

- Moved availability search, separate Calendar authorizations, slot selection,
  and copy/offer insertion state into a focused controller hook.
- Split the availability connection display and slot-selection panel into
  separate views. The Availability route now owns its page heading and OAuth
  return messages.
- Moved organizer-hours editing and save/cache state into its own hook while
  keeping the existing editor component entry point.
- Moved public offer loading, explicit booking submission, and confirmation
  status polling into a controller hook. The public page and booking form now
  own the recipient-facing layout and result states.
- Extracted pure availability link/time formatting and public Pacific-time,
  error, and status presentation helpers. Existing component exports remain
  available to current callers.

## Preserved behavior

- Organizer preferences remain in the offer's selected IANA timezone.
  Recipient-facing booking choices and confirmations remain in
  `America/Los_Angeles`, with PST/PDT daylight-saving labels and unchanged UTC
  instants. Unsaved schedule defaults remain usable without saving custom hours.
- Calendar free/busy access and booking-event permission stay separate.
  Authorization links are still accepted only from Google's accounts origin.
  Preview still cannot create canonical booking links.
- Opening or refreshing a public booking link performs a read only. An event
  requires the guest's explicit confirmation and one selected slot. Confirmation
  polling only reads delivery status and cannot submit another booking.
- Existing booking error handling, token-keyed form reset, no-referrer/noindex
  metadata, and conflict-recheck expectations remain intact. Server-side
  idempotent recovery still reconciles an uncertain event by exact event
  identity, time, and guest rather than creating a second event.
- No provider scopes, API routes, database schema, event writes, or confirmation
  delivery behavior changed.

## Validation

- Focused UI run: **14 tests passed** across availability and public-booking
  suites, including custom-hours saving/cache invalidation, OAuth denial
  messaging, explicit confirmation, read-only page load, form reset, and Pacific
  daylight-time display.
- Targeted service integration checks: **3** uncertain-event recovery, expired
  offer, and GET-safety tests passed; **4** Salesforce-conversion integration
  tests passed.
- Full workspace `pnpm check`: passed, including **421 Glyph UI tests**,
  **147 contract tests**, **30 quality-gate tests**, typecheck, lint, formatting,
  source structure, and extension parity.
- Source structure passed with **793 modules scanned** and **zero production
  value-import cycles**.
- Production artifact build passed. Route budgets remained within limits:
  initial app graph **518/600 KiB**, Emails **30/120 KiB**, Emails first load
  **585/700 KiB**, composer **17/520 KiB**. The packaged extension matched all
  16 reviewed source files; asset and production HTTP checks passed.
- Documentation links and maintained commands passed the offline documentation
  gate after this report was added.

## Evidence limits

Provider and service tests use isolated fixtures. No live Google consent, event
creation, invitation, confirmation email, or signed-in availability session was
performed for this refactor.
