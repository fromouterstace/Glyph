# Security activation and remaining evidence

These checks prevent unsupported security claims; they do not automatically
provision production access or certify the entire app.

## Database isolation and runtime privileges

`pnpm check:database-access` now requires both restricted runtime privileges and
structural RLS evidence for every Glyph table: enabled and forced RLS, policies
for reads/inserts/updates, and no trivially unconditional permissive policies.
It inspects catalogs only, prints no connection values, and fails for missing
or incomplete evidence. Policy syntax cannot prove correct tenant isolation;
role applicability, ownership paths and real cross-account operations still
require verification.

The isolated PostgreSQL suite exercises an owner-context policy against real
contacts: absent context sees no rows, each owner sees its own rows, foreign
updates affect zero rows, foreign inserts fail, and legitimate updates succeed.
The fixture role, policies and writes are rolled back. This is a tested
foundation, **not installed application RLS**.

### Owner-context rollout implemented so far

Contact/company operations, message and conversation readers, activity/overview,
signal summaries, web draft creation/edit/archive, send claim/confirmation/error
states, reply draft storage, settings and attachment metadata now run database
work through the shared owner transaction. Gmail label-message/contact storage
and conversation-header storage use it too. The owner is derived from Clerk's
validated identity; existing explicit ownership predicates remain in place.
The owner setting is parameter-bound and transaction-local, not a persistent
connection setting. Nested operations cannot change owners. Successful savepoints
restore the previous setting; failures roll back their work and context.

Queries sharing a transaction are awaited sequentially. Transactions cover
database work only, not Google requests or an HTTP response's lifetime.
Tests exercise the application helper against a real restricted PostgreSQL role
and FORCE RLS in a rolled-back fixture, including missing context, cross-owner
access, rollback, and context restoration. Concurrent company requests also
exercise a fixture trigger that rejects writes without the correct owner setting.
Additional HTTP/service tests reject missing owner settings for message, link,
event, thread and settings writes. These trigger checks observe actual context
propagation; they do not replace real RLS policy tests.

Signal aggregation and click counts also require an explicit owner, join through
owned non-archived messages and reject foreign/archived message identifiers.
ESLint blocks unscoped database/pool imports, direct PostgreSQL client factories
and dynamic imports in the migrated modules. Negative controls verify those
rules against actual lint output; this is a regression guard, not an adversarial
security boundary.

Attachment finalization commits invalid-upload quarantine before object-storage
cleanup. Failed cleanup is explicit and leaves metadata retired: invalid content
cannot be downloaded or attached again. Orphaned invalid bytes can still need
operator cleanup after a storage outage; retained metadata continues to count
toward the existing quota. No valid attachments are purged by this change.

This is a **partial rollout**: native Gmail operations, Gmail scan/lease state,
OAuth connection/state/refresh storage, alert workers, calendar settings/bookings
and public tracking still need complete owner/capability paths and real policy
tests. No production policy, role, grant or runtime secret has been changed.
Do not enable RLS on the strength of private-route coverage alone.

Production activation remains blocked on:

1. Implementing trusted transaction-local owner context across normal requests,
   background jobs, public token tracking, bookings and OAuth callbacks. Public
   bearer capabilities need narrowly scoped access, not a blanket service bypass.
2. Administrator provisioning of a non-owner/non-BYPASSRLS runtime login and
   removal of owner credentials from the published application process.
3. Reviewed policies in the development schema, cross-owner integration tests for
   all ownership paths, and a non-destructive Publish review.
4. Independent production checks. Publish copies supported policies but not
   dependent roles/functions or FORCE RLS. Never add startup or deployment DDL
   to bypass these restrictions.

Do not enable RLS without this preparation: default-deny would stop legitimate
sync, tracking, booking and OAuth operations.

## Browser script protection

The document server is configured to enforce `script-src-attr 'none'`, blocking
inline HTML event-handler attributes. Production delivery remains unverified
until publishing and live checks. React's delegated event listeners remain usable.
A separate report-only policy restricts script sources and disallows inline
scripts/eval, while preserving Google-font and image requirements.

The candidate policy is **not enforced**. No reporting collector is configured:
browser console violations can be reviewed in controlled sessions without
transmitting booking tokens, document URLs or account identifiers to a new
reporting service. Validate sign-in, Google consent, the Clerk proxy, booking,
composer and extension bridge on both domains before enforcing script sources.
The embedded Vite Preview is deliberately unchanged.

## Recovery

On 2026-11-14 the user confirmed production point-in-time recovery is enabled
with a **seven-day window**. That confirms the setting, not a successful restore.

Production restoration still requires an authorized recovery rehearsal and
recorded validation of restored schema, messages, relationships and tracking
history. Do not restore the live database merely to test it: a restore discards
writes after the selected moment. Do not substitute a code archive, application
dump job or extra schema/branch for verified recoverability.

### Safe recovery rehearsal and evidence

An administrator must first approve a provider-supported, isolated restoration
target and the exact UTC recovery point within the seven-day window. Do not use
the current live database as the target, and do not create a backup/restore job
inside the application. If an isolated restore target is unavailable in the
account's recovery controls, obtain a supported procedure from Replit before
continuing; do not substitute a live restore.

1. Record the source database identity, recovery point and expected application
   revision privately. Record an approved reference set of message and tracking
   totals/relationships for that point; do not commit customer rows or secrets.
2. Restore into the approved isolated target using platform recovery controls.
   Check the destination identity independently before confirming the operation.
3. Inspect the target using a read-only connection. Do not start an application
   connected to it with live Gmail/Calendar credentials, send email, create
   meetings, expose booking tokens or replay tracking requests.
4. Check schema and migration state, constraint validity, expected messages,
   conversation links, tracking-event relationships, attachments' metadata and
   retained/archived states against the approved reference point. Verify relevant
   object-storage generations separately: a PostgreSQL restore is not proof that
   attachment bytes are recoverable.
5. Record checks, discrepancies, actual recovery time, approved recovery point
   and reviewer privately. Only a successful restore with validated data closes
   the recovery gap. A configured retention window or green lint/test gate does
   not. No recovery rehearsal was executed during this work.

## Remote branch enforcement

The authorized GitHub integration was reattached, but still did not become
callable in this execution context. No remote branch rules were read or changed.

`pnpm check:branch-protection -- OWNER/REPO BRANCH` queries GitHub
directly when run in an authorized environment with `GITHUB_TOKEN` provided
through secure tooling. It requires current-branch checks, an app-bound `quality`
check, a fresh approving review, admin enforcement, no force pushes/deletions,
resolved conversations and no explicit review-bypass users/teams/apps.
Missing credentials, unavailable APIs and malformed policies fail closed.
Use the actual repository and protected release branch confirmed by its
administrator; the remote repository/branch has not been verified here.

The checker fetches GitHub Actions' App identity from GitHub rather than accepting
an arbitrary App publishing a check named `quality`. Missing bypass-allowance
evidence also fails closed.

This checker validates classic branch protection only. A ruleset-only repository
must be inspected separately; an unsupported/404 response is **unverified**, not
proof that the branch has no protection. Administrators must also verify the
actual workflow run. The checked-in command does not activate
required statuses, provision credentials or establish that CI ran remotely.

An authorized repository administrator must inspect the actual default/release
branches, apply the required status/review protections, and run this checker with
read access to branch administration. Verify an actual workflow and rejected
unapproved merge/force-push paths through the repository's supported controls;
do not force-push or weaken protection merely to test it. Keep remote enforcement
unverified while credentials are withheld. Repository access errors must not
be reclassified as a passing policy check.

See [the safeguard map](safety-status.md),
[database deletion protection](database-deletion-protection.md) and
[the transport audit](security-transport-audit-2026-11-14.md).

## Verification recorded on 2026-11-14

- Quality checks passed: 415 unit, 110 contract, 144 UI and 18 gate tests,
  including the 50/100/150/200-line budgets.
- All 28 database integration tests passed, including the real owner-context
  helper under FORCE RLS and savepoint rollback/restoration.
- All 210 service integration tests, the alert-queue integration test and nine
  process lifecycle tests passed.
- Fresh-build runtime verification passed with 253 authentication HTTP tests.
- The first complete command stopped because standalone production-document
  smoke targeted Vite Preview. Release HTTP/smoke checks now run only inside the
  fresh production harness. Fast and runtime checks passed after that correction;
  four unit cases prove HTTP, smoke and header errors cannot become success.
- A fresh read-only production catalog query still found 17 tables with RLS
  disabled, and production secret-existence inspection found no restricted
  runtime connection configured. No connection values were printed.
- The final remote-policy checker passed its six offline/CLI tests.
- Development database preflight correctly returned nonzero for privileged
  access and incomplete RLS. This is a detected blocker, not production proof.
- The new catalog query read production without mutation and found 17 tables,
  zero with RLS enabled/forced, and zero read/insert/update policies.
- Earlier live sign-in GET responses on both HTTPS hosts showed the older
  minimal CSP: the new inline-handler and report-only headers were not live.
- Application services restarted and the public Preview rendered successfully.

No production database roles, policies, credentials, branch rules or restoration
were changed. Production activation remains open.
