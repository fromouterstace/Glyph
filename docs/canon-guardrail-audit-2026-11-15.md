# Canon and guardrail audit — November 15, 2026

## Scope and method

Compared the maintained product/testing/database canons, workspace instructions,
README, documentation map, safeguard table and feature contracts with current
page routes, Clerk forms, API router composition, directory query behavior,
Library upload/preview boundaries, schema semantics documentation, test runners,
documentation-policy tests and checked-in quality workflow.

This is a documentation and policy-enforcement audit, not a fresh penetration
test, database catalog inspection, legal review, production benchmark or complete
line-by-line correctness proof. Historical reports and prior browser observations
are not new operational evidence from this audit.

## Gaps addressed

| Gap                                                                            | Correction                                                                                                                                                                                         |
| ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Recent Clerk/embedded-preview behavior lacked a maintained contract            | Added [authentication](authentication.md): separate login/mailbox consent, frame handoff, managed-key preservation, callback/base paths, admin separation, safe diagnosis and live-evidence limits |
| Feature contracts escaped the maintained-document gate                         | Added authentication, guardrail register, Library, Calendar, semantic integrity/roadmap and security activation to the mandatory inventory                                                         |
| No concise cross-feature change/stop checklist                                 | Added [guardrail register](guardrail-register.md), linking contracts, code/tests, external side effects, privacy boundaries and remaining acceptance evidence                                      |
| Protected-page list lagged current app routes                                  | Included contacts, companies, Library, Availability and nested Settings administration; account APIs still independently authorize                                                                 |
| Public-route summary omitted recipient booking                                 | Recorded narrow public booking offers and side-effect-free GETs without treating token possession as account identity                                                                              |
| Search/order semantics were undocumented                                       | Added alphabetical default, global pre-pagination search/sort, unknown dates last, stable ties, page resets and communication-only last touch                                                      |
| Safe previews could be mistaken for sanitized files                            | Explicitly distinguished storage checks and inert rendering from malware scanning, DLP, redaction and content disarm; downloads remain potentially unsafe externally                               |
| Database guide described obsolete physical draft deletion                      | Corrected normal removal to retained-state archival and preserved destructive-approval requirements                                                                                                |
| Readiness guide carried an obsolete relationship count                         | Referred to the semantic inventory rather than repeating a conflicting fixed count                                                                                                                 |
| Workspace instructions required a running Preview for the full runtime harness | Distinguished self-starting isolated runtime verification from standalone HTTP/smoke commands                                                                                                      |
| Operational observations could look current                                    | Labeled earlier browser/build observations historical and linked current auth diagnosis rules                                                                                                      |
| Privacy safeguards could be misread as certification                           | Made GDPR/CCPA/CPRA legal/operational evidence boundaries explicit                                                                                                                                 |

## Executable protection

The existing documentation checker still runs in the mandatory fast gate.
Added positive and negative controls for the seven newly included safety/feature
contracts: required membership, missing file and missing index entry. Existing
controls for broken local links, obsolete commands and checker bypass remain.
Tests retain the 50/100/150/200-line layer budgets; no threshold, auth rule,
database rule or release gate was weakened.

The checker verifies document presence, indexing, local targets and root command
references. It does not prove arbitrary prose is accurate, detect every possible
omission, or ensure a future author follows a manual checklist.

## Remaining boundaries

- Current production RLS, runtime database permissions, two-person approval
  activation, remote branch rules and successful isolated backup restoration
  require independent authorized evidence; no such settings changed here.
- Google sign-in completion for the affected account remains separate from a
  successful fresh-browser Google identifier page.
- File safety requires a separately designed scanner/content-processing policy
  before any clean-file claim; no new processor or data transmission was added.
- Static tests and documentation cannot establish an app-wide less-than-one-
  percent regression probability or comprehensive regulatory compliance.
- No production database access, schema/data mutation, real mail, booking,
  tracking request or publication was performed by this audit.

## Verification recorded for this audit

- `pnpm check` passed: database-safety review validation, documentation indexing,
  source structure, zero-warning lint, formatting, workspace TypeScript,
  mandatory discovery, selected-source coverage and gate negative controls.
- Executed 466 fast unit checks, 110 contracts, 172 frontend checks and 19 gate
  controls with no failures. The documentation-policy suite has 22 cases,
  including 15 added inventory and missing/unindexed-contract controls.
- Explicit Prettier verification covered every changed Markdown file; whitespace
  validation passed.
- Database/service integration, fresh runtime, live OAuth and production checks
  were not rerun: no application code, schema or deployment behavior changed.

These counts describe this audit run only, not a permanent coverage or
production-health guarantee.
