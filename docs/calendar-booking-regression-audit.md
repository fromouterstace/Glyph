# Calendar booking regression audit

This audit covers the self-serve booking feature and the release paths that
exercise it. It is not an exhaustive security assessment of unrelated features,
proof of a working production OAuth client, or a measured regression probability.

## Findings addressed

| Gap                                                                                                  | Correction and retained evidence                                                                                                                                                                                                             |
| ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A recipient form retained guest details and confirmation when navigating to another booking token    | Key the form lifecycle to the token. The UI suite switches links and checks that guest identity and confirmation are cleared. Submission also checks explicit confirmation in code, not just browser form validation.                        |
| A successful Google insert followed by a failed response could make its own retry appear unavailable | Reproduce a provider-side event plus a busy slot. Recover only a matching deterministic event, without issuing another insert. Compare timestamp instants rather than timestamp spelling; reject cancelled, malformed, or mismatched events. |
| Equivalent timestamp offsets could produce duplicate offered choices                                 | Validate uniqueness by instant and reject the offer before storage or provider writes.                                                                                                                                                       |
| Booking tests were discoverable by glob but not mandatory                                            | Require both Calendar UI suites and the booking contract inventory in the existing runner checks. Keep a checklist of critical integration cases so deletion cannot silently shrink this protection.                                         |
| Release smoke omitted the booking document and could miss its lazy chunk                             | Require the booking document, both Calendar chunks, and a side-effect-free invalid-token API probe. Add negative controls for missing chunks and unauthenticated booking-management writes.                                                  |
| The independent header oracle expected the general referrer policy for every page                    | Require `no-referrer` and `noindex, nofollow` for exact booking-document paths, including GET, query URLs, and HEAD. Keep the existing policy unchanged for other documents.                                                                 |

## Coverage map

- **Pure rules:** date/time zone validation, DST, busy overlaps, bounded
  suggestions, request privacy, provider-error classification and independent
  document-security assertions.
- **Contracts:** exact generated client URLs, extension bridge methods and paths,
  trusted callers and Google consent destinations, Gmail draft preservation,
  security headers, required suites, assets, and runner wiring.
- **PostgreSQL/provider integration:** incremental booking consent, owner-bound
  event creation, limited public responses, full-row token/guest privacy,
  explicit confirmation, missing/cross-site Origin, conflicts, expiry,
  active-offer limits and owner independence, concurrent overlap and retries,
  ambiguous provider results, quota failure without consuming the offer, and
  rejection of incomplete booked-state rows.
- **Recipient UI:** no booking on load, confirmation guard, token-scoped form
  state, used/expired/error states, safe errors, privacy metadata lifecycle and
  preservation of clickable booking URLs in rich and plain-text email.
- **Release/runtime:** existing quality gates, full isolated database
  integration, real-auth HTTP probes, freshly compiled production web, booking
  document/API smoke, extension archive checks and required lazy chunks.

The 50/100/150/200-line unit/contract/integration/end-to-end budgets remain
enforced. Source-file and filesystem checks belong to the contract layer.
The audit does not relax test-hiding, lint, coverage-inventory or build gates.
No real Google Calendar event or guest invitation is required by these tests.

## Verification snapshot — 2026-11-14

| Gate                     | Result                                                                                                                                                                       |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm check`             | Passed: database/documentation/structure checks, lint, formatting, types, required discovery, 386 unit cases, 99 contract cases, 142 UI cases and 19 gate negative controls. |
| `pnpm check:integration` | Passed: 25 database cases, one alert-queue journey, 198 service cases and nine process cases.                                                                                |
| `pnpm check:runtime`     | Passed: fresh production frontend build, asset/extension/security-header checks, 252 real-auth HTTP cases and expanded document/API/asset smoke.                             |

The development API and web workflows were restarted successfully. Production
was not modified by this audit; these results do not close the live evidence
boundaries below.

## Remaining evidence boundaries

- Production OAuth consent, the new Google scope, actual invitation delivery and
  the installed Gmail extension still require a controlled post-publish check.
- Mocks simulate successful external side effects followed by failed responses;
  this does not prove recovery from every OS termination or Google failure mode.
- Google does not provide atomic “insert only while free.” A direct Calendar
  edit can race with the final check.
- An expiring booking URL is a bearer capability, not proof of the guest's
  identity. A forwarded link can be used by its holder.
- Passing suites and selected-source coverage thresholds do not establish a
  regression probability below one percent. That claim would need defined
  outcomes and sufficient independent production observations.
