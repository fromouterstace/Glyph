# Guardrail register and change checklist

This register maps maintained rules to checked-in enforcement. It is not a
security certification, a new authorization, or a claim about current production.
Use [safeguard status](safety-status.md) for evidence boundaries and
[testing canon](testing-canon.md) for executable commands.

| Boundary                               | Canon / maintained contract                                                                 | Implementation and evidence to preserve                                                                                                                                                                                                | Remaining acceptance boundary                                                                                                |
| -------------------------------------- | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Identity, embedded login and callbacks | [Authentication](authentication.md)                                                         | [Auth forms](../artifacts/glyph/src/components/auth-form.tsx), [form regression tests](../artifacts/glyph/tests/auth-form.test.tsx), [sign-in walls](../artifacts/glyph/tests/auth-gate.test.tsx)                                      | Actual Google account and published-domain callback completion                                                               |
| Tenant and admin authorization         | [Product canon](glyph-canon.md), [security activation](security-activation.md)              | [Router composition](../artifacts/api-server/src/routes/index.ts), [admin isolation tests](../scripts/tests/system-admin.integration.test.mjs); independent session/owner/origin checks on each private router                         | Production RLS and restricted-role provisioning; an admin UI link is not authority                                           |
| Email truth, sending and replies       | [Composer](web-composer.md), [conversations](email-conversations.md)                        | Mandatory send/reply/uncertainty, message-reference and Bcc-privacy suites; no inferred opens or automatic ambiguous resend                                                                                                            | Controlled live Gmail/extension/recipient behavior                                                                           |
| Gmail grants and read quotas           | [Personal OAuth](gmail-per-user-oauth.md), [label import](gmail-label-import.md)            | Owner/session/PKCE binding, encrypted grants, mailbox-generation tests, partial-progress and read-budget coverage                                                                                                                      | Live consent and provider limits; no shared-connector fallback after personal disconnect                                     |
| Availability and recipient booking     | [Calendar](calendar-availability.md)                                                        | Explicit confirmation, no event on GET, expiring tokens, concurrency/recovery tests, Pacific display and confirmation queue                                                                                                            | Direct Google edits can race; invitations/API acceptance do not prove inbox delivery                                         |
| Contacts and companies                 | [Companies and directory ordering](companies.md)                                            | [Directory search tests](../artifacts/glyph/tests/directory-search.test.tsx), [pagination tests](../artifacts/glyph/tests/directory-pagination.test.tsx), [company service isolation](../scripts/tests/companies.integration.test.mjs) | Only stored correspondence; unknown last touch is not zero; social URLs do not verify company ownership                      |
| Private files                          | [Library](library.md), [composer attachments](web-composer.md)                              | [Library isolation tests](../scripts/tests/library.integration.test.mjs), [PDF renderer tests](../artifacts/glyph/tests/library-pdf-render.test.tsx), generation pinning and retained quotas                                           | No integrated malware scan or content-disarm guarantee; unsupported files download only                                      |
| Schema semantics and recoverability    | [Database safety](database-safety.md), [integrity contract](database-integrity-contract.md) | [Semantic PostgreSQL tests](../scripts/database-integrity.integration.test.mjs), append-only review gate, exact reviewed readiness variants                                                                                            | Actual Publish diff, staged support keys, authorized repair, isolated restore and object-generation recovery                 |
| HTTP, rendering and secrets            | [Header delivery](html-security-header-delivery.md), [product canon](glyph-canon.md)        | Real document/asset GET and HEAD checks, independent policy oracle, inert email rendering, asset/ZIP secret-scan poison fixtures                                                                                                       | Both live origins, TLS and edge headers; no claim of absolute secret absence or complete XSS prevention                      |
| Session/latency/process health         | [Operations](operations-runbook.md)                                                         | Proxy listener/deadline, bounded readiness, auth-poll-stop, uncertain-send and process recovery suites                                                                                                                                 | Baseline-comparable latency and live warning/probe evidence, not arbitrary synthetic speed claims                            |
| Quality and documentation              | [Testing canon](testing-canon.md), [documentation map](index.md)                            | Zero-warning lint, types, 50/100/150/200 budgets, required-suite discovery, selected-source coverage, documentation-policy negative controls                                                                                           | Remote CI secrets/required statuses/branch rules and observed release regressions                                            |
| Privacy and compliance claims          | [Safeguard status](safety-status.md), [product canon](glyph-canon.md)                       | Data minimization, sanitized logs, private storage, retained-state rules and no invented erasure guarantees                                                                                                                            | Legal applicability, notices, agreements, subject-rights process, retention and operational evidence require separate review |

## Required change questions

CRM lead intake follows the [CRM contract](crm.md). Preserve
[CSV validation tests](../scripts/test-crm-lead-csv.mjs),
[owner/transaction and duplicate tests](../scripts/tests/crm.integration.test.mjs),
and [entry/import UI tests](../artifacts/glyph/tests/lead-import.test.tsx).
Preview is not authorization to write; imports cannot overwrite existing data
or authorize email sending. No guard or test claim proves marketing consent.

1. Which rule, maintained contract, schema/OpenAPI field and user-facing caveat
   change? Name the relevant row above before implementing a new boundary.
2. Is there a new public route, background worker, provider scope, external host,
   administrator action or private-file renderer? Document its authority, input
   validation, output minimization and denial cases. Sibling routers do not
   inherit another router's local middleware.
3. Does an external side effect survive a database rollback? Document idempotency,
   uncertainty, recovery and explicit approval before adding retries.
4. Is this a new constraint or a different catalog representation? Compare full
   definitions and existing data read-only before changing anything. Use exact
   reviewed equivalence variants, never a global readiness relaxation.
5. Which test fails before the fix, and which gate discovers and runs it?
   Preserve size limits and existing lint/coverage thresholds; do not use counts
   or suppressions to manufacture certainty.
6. What remains unverified remotely? Separate policy, code, local tests and
   operational evidence. No document, comment, approval placeholder or passing
   fixture activates a database role, RLS, branch rule or restore guarantee.
7. Are data contents or identifiers being sent to a new scanner, viewer,
   analytics service or log destination? Treat this as a separate privacy and
   provider boundary; do not silently transmit documents or email contents.

## Stop conditions

Stop for missing target-specific recovery evidence or approval, an unreviewed
destructive migration, unexpected catalog drift, cross-owner access, unsafe
token/PII logging or an ambiguous external write. An emergency or monitoring
alert does not authorize weakening identity checks or production data repair.
Follow the existing supported release and two-person destructive-exception
policy; do not simulate independent approvals or bypass a denied permission.

The documentation gate checks local references, maintained-document indexing and
root command existence. It cannot determine that all prose is true, that every
future change was documented, or that these operational steps happened.
