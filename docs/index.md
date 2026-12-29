# Glyph documentation map

## Authority and change control

1. [Product and safety canon](glyph-canon.md) governs intended behavior.
2. The specific contracts below define each feature's limits and safety rules.
3. Code, schemas, tests and observed responses establish implementation evidence.
   If they conflict with the canon, investigate and update the implementation,
   contract and tests together; do not silently choose whichever is convenient.
4. Runbooks describe procedures, not authorization to perform them.
5. Dated audits preserve historical observations, not current deployment proof.

Start with the [README](../README.md) for product/setup and
[workspace instructions](../replit.md) for implementation work.

## Maintained contracts and operating guidance

- [Sequences staged support-key review package](approvals/sequence-support-keys/README.md)

- [Product and engineering canon](glyph-canon.md)
- [Testing canon and command requirements](testing-canon.md)
- [Safeguard status and evidence boundaries](safety-status.md)
- [Guardrail register and required change questions](guardrail-register.md)
- [Authentication, embedded previews and callback boundaries](authentication.md)
- [Claude remote MCP access and OAuth limits](claude-mcp.md)
- [Anthropic skill library, runner limits and private run history](anthropic-skill-library.md)
- [Frevana company research queue and worker protocol](company-research.md)
- [Security activation and remaining evidence](security-activation.md)
- [Discord change monitors and their limits](change-monitors.md)
- [Tracking data governance and classification limits](tracking-data-governance.md)
- [Database safety and Publish review](database-safety.md)
- [Database semantic integrity contract](database-integrity-contract.md)
- [Database integrity implementation roadmap](database-integrity-roadmap.md)
- [Deletion policy and unfinished activation](database-deletion-protection.md)
- [Proposed publish constraint repair and approval requirements](approvals/publish-constraint-repair/README.md)
- [Operations, monitoring and release observations](operations-runbook.md)
- [Company identity, contacts and external social profiles](companies.md)
- [Leads, Opportunities and exact CRM terminology](crm.md)
- [Shared signed-in viewing and edit authority](shared-records.md)
- [Conversation grouping and historical recovery](email-conversations.md)
- [Gmail label imports and contacts](gmail-label-import.md)
- [Per-user Gmail OAuth](gmail-per-user-oauth.md)
- [Calendar availability sharing](calendar-availability.md)
- [Private document library and safe previews](library.md)
- [Automatic email sequences and scheduling safeguards](sequences.md)
- [Individual lead sequence review and scheduling](individual-sequences.md)
- [Slack activity forwarding and consent safeguards](slack-alerts.md)
- [Discord activity forwarding and privacy limits](discord-alerts.md)
- [Salesforce activity, sequence personalization and copy safeguards](salesforce-activity.md)
- [Automatic Salesforce CRM sync and Contacted status](salesforce-crm-sync.md)
- [Secondary web composer and attachments](web-composer.md)
- [Production HTML security delivery](html-security-header-delivery.md)

## Evidence and outstanding work

The [modularization roadmap](modularization-roadmap.md) orders the audit's
opportunities into a safety-baseline phase and six bounded implementation phases,
with prerequisites, preserved behavior and explicit exit gates.

The [Phase 0 baseline](modularization-phase-zero-baseline-2026-12-06.md) records
current source-graph evidence, checker controls, existing behavior-preservation
tests and known validation limits.

The [Phase 1 foundations report](modularization-phase-one-foundations-2026-12-07.md)
records the extracted integrity and Salesforce boundaries, preserved semantics,
and local regression results.

The [Phase 2 mailbox boundaries report](modularization-phase-two-mailbox-boundaries-2026-12-07.md)
records guarded route extraction, the personal/legacy Gmail boundary, and its
service and HTTP validation.

The [Phase 3 worker lifecycle report](modularization-phase-three-worker-lifecycle-2026-12-07.md)
records production worker startup/shutdown wiring, process tests, preserved
side-effect behavior, and in-flight shutdown limits.

The [Phase 4 Gmail extension report](modularization-phase-four-gmail-extension-2026-12-08.md)
records the content-script extraction and regression evidence.

The [Phase 5 shared frontend foundations report](modularization-phase-five-foundations-2026-12-08.md)
records the utility, route/provider/session extraction and its regression and
lazy-bundle evidence. The
[Phase 5 composer report](modularization-phase-five-composer-2026-12-08.md)
records the composer controller and presentation extraction and its
behavior-preservation tests. The
[Phase 5 audience/enrollment report](modularization-phase-five-audience-enrollment-2026-12-08.md)
records the flow-specific controller and selection-policy extraction, its
preserved permissions and limits, and validation evidence. The
[Phase 5 individual-review report](modularization-phase-five-individual-review-2026-12-08.md)
records the review controller and presentation boundaries, saved-revision and
approval invariants, and verification results. The
[Phase 5 rich-editor report](modularization-phase-five-rich-editor-2026-12-08.md)
records the content, configuration, editor-state, and toolbar boundaries, plus
the behavior and bundle checks. The
[Phase 5 calendar interfaces report](modularization-phase-five-calendar-interfaces-2026-12-08.md)
records settings, availability, public booking boundaries, timezone and recovery
invariants, and verification results. Phase 5 is complete. The
[Phase 6 validation and contract ownership report](modularization-phase-six-validation-2026-12-09.md)
records the gate-suite split, measured runner overlap, preserved failure
propagation, the extracted Gmail/Calendar test fixture and suites, and reasons
no API-spec fragmentation was warranted.

The [end-to-end modularization audit](modularization-refactor-audit-2026-12-06.md)
records the source inventory, dependency analysis, prioritized extraction
opportunities, risky non-refactors and behavior-preservation requirements.
It is a static architecture audit, not a runtime or production attestation.

The [individual bulk-approval schedule audit](individual-bulk-approval-audit-2026-12-02.md)
records the DeliOne validation rejection, dated live schedule evidence, and
preflight/error-message/test gaps for the next implementation pass.

The [Claude MCP audit](claude-mcp-audit-2026-11-29.md) records the local OAuth
implementation, explicit no-deletion rule, completed checks, and remaining
publication/Claude verification.

The [November 15 route/security audit](route-security-audit-2026-11-15.md)
records API/path redundancy review, the OAuth HEAD fix, explicit mailbox-router
ownership and duplicate-route negative controls.

[The safeguard status table](safety-status.md) distinguishes local mechanisms,
deployment prerequisites and unresolved evidence. It does not certify production.
The [security remediation roadmap](security-remediation-roadmap.md) preserves
dated finding details; verify their current state before treating an entry as
open or closed.

Files named `*-audit*.md`, `*-verification.md`, `test-gap-closure.md`,
`test-stack-audit.md`, `quality-audit.md` and `refactor-audit.md` are evidence
snapshots, not stronger authority than the maintained contracts. Dates, test
counts and statements such as “not published” describe the recorded run only.
The latest [coverage audit](test-coverage-audit-2026-11-12.md) and
[documentation audit](documentation-audit-2026-11-12.md) record their own scope.
The [simplification audit](simplification-audit-2026-11-12.md) records the
reachability/complexity methodology, removals and remaining limits.
The [transport and authentication audit](security-transport-audit-2026-11-14.md)
records observed published headers, authentication probes and unresolved
database security limits.
The [November 15 canon/guardrail audit](canon-guardrail-audit-2026-11-15.md)
records newly codified boundaries, stale-guidance corrections and the expanded
documentation gate; it is not a new production attestation.
The [November 15 build/code audit](build-code-audit-2026-11-15.md) records
unused-dependency cleanup, the removed internal wrapper and new frontend/API
dead-file contract checks, including retained runtime and compatibility code.

## Keeping documentation accurate

Run `pnpm check:docs` after changing documentation or root commands. It checks
local Markdown link targets, root `pnpm` script names in maintained command
examples, and that this index reaches the maintained documents. It performs no
network requests, credential operations or database access. It does not verify
external URLs, heading fragments, factual claims, remote configuration or
production readiness; those need review and dated evidence.

When a product or safety contract changes, update the relevant contract,
README/setup instructions, operating procedure, API/schema and tests together.
Keep unknowns explicit. Never turn a policy, a configuration flag, a passing
fixture or an old audit into a claim that production enforcement is active.

Shared cross-account viewing of Leads, Contacts, Companies, Library contents
and Sequences follows the [shared-record permission contract](shared-records.md).
