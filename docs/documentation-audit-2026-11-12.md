# Documentation and guardrail audit — November 12, 2026

Reviewed the README, workspace instructions, product/testing canons, company
contract, database safety/deletion guidance and operations runbook against root
commands, CI wiring, smoke probes and the existing implementation boundaries.
Historical audits were retained rather than overwritten as current truth.

## Corrections

- Added a documentation authority/index map and safeguard-status table.
- Distinguished policy, implemented mechanisms, local tests and unverified
  remote enforcement, including production deletion protection and recovery.
- Removed wording that could imply operational approval permits printing a
  secret. Secret values must never be printed or logged.
- Documented fresh-build runtime requirements and the difference between a fast
  bundle build, full local regression verification and published acceptance.
- Corrected smoke guidance: it includes unauthenticated denied-write probes,
  not only GETs. No authenticated customer write, live email or real pixel is
  authorized by running a smoke command.
- Narrowed readiness and shutdown claims. A readiness response is not a complete
  schema/provider check; forced shutdown is not a rollback guarantee.
- Made company social-profile limitations explicit, including manual-only links,
  no automatic discovery/API feed and no TikTok support.
- Removed multiple top-level titles from the canons and replaced a misleading
  “full quality” build description.
- Added mandatory offline documentation checks and negative controls for missing
  local targets, obsolete root commands and lost maintained-document indexing.

## Limits

The documentation check verifies structure and command references, not the truth
of arbitrary prose, external pages or fragment anchors. No production data,
credentials, permissions, publishing settings or external social connections
were changed. Live operational claims remain subject to current evidence.

## Verification recorded

- Offline documentation gate: 33 Markdown files, 84 local links and 59 maintained
  root-command references passed.
- All 340 unit checks passed, including seven new documentation-policy scenarios
  and required-source/discovery controls.
- All 18 gate controls passed, including the executable proof that a failed
  documentation gate stops lint/tests while preserving database safety first.
- Zero-warning lint, workspace formatting, explicit maintained-document
  formatting and whitespace checks passed.

Application behavior did not change. Authenticated browser, provider, production
database and external configuration checks were not repeated for documentation
changes; their earlier evidence must not be reported as a new verification.
