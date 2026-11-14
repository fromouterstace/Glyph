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

Production documents now enforce `script-src-attr 'none'`, blocking inline
HTML event-handler attributes. React's delegated event listeners remain usable.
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

## Remote branch enforcement

The authorized GitHub integration is attached, but its credentials are withheld
in this execution context. No remote branch rules were read or changed.

`pnpm check:branch-protection -- fromouterstace/Glyph main` queries GitHub
directly when run in an authorized environment with `GITHUB_TOKEN` provided
through secure tooling. It requires current-branch checks, an app-bound `quality`
check, a fresh approving review, admin enforcement, no force pushes/deletions,
resolved conversations and no explicit review-bypass users/teams/apps.
Missing credentials, unavailable APIs and malformed policies fail closed.

The checker fetches GitHub Actions' App identity from GitHub rather than accepting
an arbitrary App publishing a check named `quality`. Missing bypass-allowance
evidence also fails closed.

This checker validates classic branch protection only. A ruleset-only repository
must be inspected separately; an unsupported/404 response is **unverified**, not
proof that the branch has no protection. Administrators must also verify the
actual workflow run. The checked-in command does not activate
required statuses, provision credentials or establish that CI ran remotely.

See [the safeguard map](safety-status.md),
[database deletion protection](database-deletion-protection.md) and
[the transport audit](security-transport-audit-2026-11-14.md).

## Verification recorded on 2026-11-14

- Quality checks passed: 405 unit, 110 contract, 144 UI and 19 gate tests,
  including the 50/100/150/200-line budgets.
- All 27 database integration tests passed, including the isolated RLS fixture.
- Fresh-build runtime verification passed with 253 authentication HTTP tests.
- The final remote-policy checker passed its six offline/CLI tests.
- Development database preflight correctly returned nonzero for privileged
  access and incomplete RLS. This is a detected blocker, not production proof.
- The new catalog query read production without mutation and found 17 tables,
  zero with RLS enabled/forced, and zero read/insert/update policies.
- Final live sign-in GET responses on both HTTPS hosts still showed the older
  minimal CSP: the new inline-handler and report-only headers were not live.
- Application services restarted and the public Preview rendered successfully.

No production database roles, policies, credentials, branch rules or restoration
were changed. Production activation remains open.
