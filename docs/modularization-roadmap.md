# Modularization and refactor roadmap

## Purpose and authority

Implement the opportunities from the
[static architecture audit](modularization-refactor-audit-2026-12-06.md)
incrementally, without changing user-visible behavior or weakening regression
protection. The user's supplied highest-value-opportunities summary is the
scope reference; this roadmap translates it into ordered, reviewable phases.

The [product canon](glyph-canon.md), [testing canon](testing-canon.md),
[guardrail register](guardrail-register.md), and
[safety status](safety-status.md) remain authoritative. Audit measurements are
dated observations, not evidence that today's gates or production are healthy.

**Current status:** Phases 0–5 are complete; Phase 6 has not started.
Phase 0's baseline and behavior/test matrix are recorded in
[`modularization-phase-zero-baseline-2026-12-06.md`](modularization-phase-zero-baseline-2026-12-06.md);
Phase 1's extracted interfaces and validation evidence are recorded in
[`modularization-phase-one-foundations-2026-12-07.md`](modularization-phase-one-foundations-2026-12-07.md);
Phase 2's route and transport boundaries are recorded in
[`modularization-phase-two-mailbox-boundaries-2026-12-07.md`](modularization-phase-two-mailbox-boundaries-2026-12-07.md).
Phase 3's worker lifecycle and side-effect evidence is recorded in
[`modularization-phase-three-worker-lifecycle-2026-12-07.md`](modularization-phase-three-worker-lifecycle-2026-12-07.md).
This roadmap is not authorization to begin Phase 6 automatically.

## Rules for every phase

- No rewrite, microservices, universal queue/repository framework or global UI
  state store. Extract a responsibility only when its owner and interface are clear.
- Preserve route paths, response contracts, owner/shared-read distinctions,
  mailbox checks, same-origin checks, scoped MCP consent and public-token guards.
- Preserve Gmail-native Send/Undo, actual sender identity, confirmation
  invalidation after edits, stable Message-IDs and no automatic uncertain-send
  retries. Provider side effects can survive local database rollback.
- Preserve Salesforce My Domain guidance for
  `https://connect-flow-3312.my.salesforce.com`, organization acceptance checks, durable
  quotas/cooldowns, principal-scoped caches and existing polling behavior.
  Refactoring does not introduce a global 15,000-call counter or authorize
  changing limits, schedules, scopes, credentials or provider writes.
- Preserve retained-state deletion, storage-generation binding, schema history
  and database capabilities. No schema changes, production writes, startup DDL,
  live test email or provider configuration changes are included.
- Keep independent test oracles independent. No removed tests, raised budgets,
  disabled gates, longer deadlines, broad exemptions or lowered coverage.
- Keep move-only changes separate from feature fixes. Start with characterization
  of an actual coverage gap rather than adding redundant snapshots.
- Use temporary compatibility exports when helpful. Avoid combining folder
  renames, state-machine rewrites and behavior changes in one delivery.
- Do not start a dependent phase until its prerequisites meet their exit gates.
  Stop if current code has drifted from the audit or an external blocker prevents
  honest validation; record evidence rather than calling an unrun check green.

## Phase 0 — Establish the refactor safety baseline

**Goal:** Make the audit reproducible enough to detect structural regression and
give later work a concrete behavior-preservation checklist.

**Scope:**

1. Refresh the source inventory against current code; record revision, commands,
   results, exclusions and pre-existing failures in a dated baseline report.
2. Reuse the compiler-resolved source-structure checker to distinguish explicitly
   type-only and value imports, including aliases, re-exports and literal dynamic
   imports. Keep the current reachability result and fail-closed loading checks.
3. Add a bounded production value-import cycle check. Define the exact app/shared
   source scope, report an actionable cycle path, and disclose generated code,
   nonliteral loading and extension-global limits. Do not silently ignore
   unsupported constructs or treat type-only cycles as runtime failures.
4. Add positive and negative controls for cycles, aliases, re-exports and type
   erasure; preserve the existing check's contract tests and runner inventories.
   Module size and fan-in remain advisory, not new arbitrary hard limits.
5. Create a refactor risk-to-test matrix for the phases below. Locate existing
   coverage before adding tests; record missing characterization as a phase
   prerequisite rather than claiming it exists.
6. Reconcile only independently verified stale summary wording about MCP
   permissions/rate limits and Salesforce automatic writes. Do not change policy,
   grant permissions, or convert historical observations into live attestations.

**Exit gates:** New checker tests and negative controls pass; the existing
source-structure and contract/discovery checks remain intact; docs, complexity,
format, lint and type checks pass through the normal quality chain. Any unrelated
failure is recorded as a blocker, not suppressed. No runtime behavior, schema,
provider policy or generated client change is included.

**Evidence limit:** This phase does not complete OAuth in a browser, prove live
provider delivery, verify production, or establish a numerical regression rate.

## Phase 1 — Extract low-level foundations

**Prerequisite:** Phase 0.
**Audit coverage:** R02, R03, the leaf-type portion of R12.

**Status:** Complete. See the
[Phase 1 evidence report](modularization-phase-one-foundations-2026-12-07.md).

- Move integrity contract types into a dependency-free module; split base
  contracts from explicit aggregation without changing any accepted semantics.
- Separate Salesforce transaction/capability/lock primitives and identity types
  from CRM paging/storage ownership. Keep public interfaces stable.
- Extract shared Gmail MIME types only if needed to make ownership one-way.

**Exit gates:** Contract entries and semantic equivalences are unchanged;
database integrity/readiness tests and affected Salesforce quota, transport and
mirror tests pass. Value-import cycles remain absent. No migration or write
retry is introduced.

## Phase 2 — Separate mailbox services and transport adapters

**Prerequisite:** Phase 1.
**Audit coverage:** R01, remaining R12; only justified R18 moves.

**Status:** Complete. See the
[Phase 2 evidence report](modularization-phase-two-mailbox-boundaries-2026-12-07.md).

- Keep explicit guarded router composition; extract message queries, draft
  mutation, send/reconciliation, activity and settings responsibilities.
- Make personal Gmail versus legacy shared-connector adaptation explicit,
  without removing authorized compatibility behavior.

**Exit gates:** Route/method/status and owner-denial contracts remain unchanged;
drafts, attachments, replies, uncertain sends and HTTP tests pass. A personal
disconnect cannot fall back to a shared mailbox. Child-router isolation tests
show that authorization does not depend on an unrelated sibling.

## Phase 3 — Make worker lifecycle and side-effect phases explicit

**Prerequisite:** Phases 0–2.
**Audit coverage:** R05, R13.

**Status:** Complete. See the
[Phase 3 evidence report](modularization-phase-three-worker-lifecycle-2026-12-07.md).

- Introduce a small production worker lifecycle registry and test start/stop
  ordering, duplicate starts, shutdown scheduling and bounded in-flight behavior.
- Extract narrowly typed preparation/outcome boundaries only where calendar or
  sequence orchestration needs clearer ownership.

**Exit gates:** Process/lifecycle tests exercise production composition, not
only the Express app fixture. Lease renewal, latest checkpoint propagation,
reply-stop checks, idempotent booking recovery and uncertain-write holds remain
intact. Each provider retains its own retry and consent semantics.

## Phase 4 — Modularize the Gmail extension

**Prerequisite:** Phase 0 and stable backend interfaces from Phase 2.
**Audit coverage:** R04.

**Status:** Complete. See the
[Phase 4 Gmail extension report](modularization-phase-four-gmail-extension-2026-12-08.md).

- Separate pure recipient/snapshot policy, Gmail DOM adaptation, tracking
  preparation/recovery and listener/observer lifecycle.
- Retain the current manifest/content-script composition and bridge contract.

**Exit gates:** DOM/background contracts and packaged-source parity pass.
Multiple compose windows, helper-editor exclusion, recipient changes, native
Send, invalidated extension contexts and disposal retain their regression tests.
Any actual Chrome/Gmail acceptance remains a separate authorized observation.

## Phase 5 — Split frontend controllers by feature

**Prerequisite:** Phase 0; later feature changes must use stable backend contracts.
**Audit coverage:** R06–R11.

- Start with pure formatting/path utilities and focused session/cache helpers,
  retaining compatibility exports for the widely imported utility module.
- Separate App route/provider/session wiring without losing lazy loading.
- Extract composer, audience/enrollment, individual review, rich editor and
  calendar controllers/views in separate domain-sized deliveries.

**Exit gates:** UI/component tests retain edits during refresh, account-switch
clearing, scoped selection, report fingerprints, copy-review invalidation,
attachment generations, partial approval outcomes and timezone behavior.
Bundle/lazy-route gates remain intact. Different picker limits and permissions
are not flattened into a universal flow.

**Status:** Shared frontend foundations, composer controller,
audience/enrollment state, individual-review, and rich-editor extractions are
complete, as is calendar interface separation. See the
[Phase 5 foundations report](modularization-phase-five-foundations-2026-12-08.md),
[composer report](modularization-phase-five-composer-2026-12-08.md), and
[audience/enrollment report](modularization-phase-five-audience-enrollment-2026-12-08.md),
the [individual-review report](modularization-phase-five-individual-review-2026-12-08.md),
the [rich-editor report](modularization-phase-five-rich-editor-2026-12-08.md),
and [calendar interfaces report](modularization-phase-five-calendar-interfaces-2026-12-08.md).

## Phase 6 — Reorganize validation and contract ownership

**Prerequisite:** Stable earlier extractions and measured evidence of remaining
maintenance or execution costs.
**Audit coverage:** R14, R15; conditional R17/R18.

- Split large suites by business invariant while retaining independent provider
  transport tests and bidirectional discovery.
- Measure actual aggregate/dedicated validation overlap before changing
  orchestration. Keep all blocking checks and failure propagation.
- Consider OpenAPI fragments, client parser/configuration separation and feature
  directories only when they solve a demonstrated problem. Regenerate clients;
  never edit generated output manually.

**Exit gates:** All previous required suites are discovered and executed by
documented runners; deliberate failures still stop the aggregate chain.
Operation IDs, URLs, exports, query keys and public schemas remain stable.
No speed or API-budget improvement is claimed without measurement.

**Status:** Exit gates passed. See the
[Phase 6 validation and contract ownership report](modularization-phase-six-validation-2026-12-09.md).

## Delivery and evidence

Each phase should end with its changed interfaces, preserved invariants, exact
checks/results, known exclusions and remaining blockers recorded. High-risk
phases can contain several bounded deliveries; this roadmap does not imply a
single large merge for each phase.

Phases 3–5 have separate ownership areas but are serial by default. Parallel
execution is appropriate only after prerequisites are satisfied and file/interface
conflicts are explicitly ruled out. Later phases remain roadmap entries rather
than automatically started implementation tasks.
