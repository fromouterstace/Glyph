# Slack activity forwarding

## Product and authorization

Glyph forwards newly recorded **sent confirmations, pixel-load signals, tracked-link
requests and replies** to `#ops-sales` through the project Slack integration.
The bot must already be a member. Connecting Slack or posting a test does not
subscribe any Glyph account.

In **Settings → Slack activity**, a signed-in system administrator can enable
sharing **their own account's activity only**. This uses the existing verified
administrator policy, not a new role grant. Ordinary authenticated accounts can
read their own status and disable their own subscription, including after losing
administrator access. They cannot enable forwarding or send connection tests.
The worker rechecks administrator eligibility before sending.

Enabling verifies and pins the workspace and channel IDs. Reconnecting Slack to
another workspace, removing the bot, renaming/archiving the channel or losing
administrator eligibility must not redirect private activity elsewhere.
Even re-enabling cannot replace a previously pinned destination; that requires
a separately reviewed destination-reset flow.
Mutations require the existing session and trusted same-origin checks.
Request bodies cannot select an owner, workspace or destination.

## Data shared and signal limits

Posts include the signal type, subject, To address and occurrence time. Do not
include message bodies, attachments, attachment access URLs, tracked destinations,
tracking tokens, IP addresses or user agents. Subject/address control characters
are removed and Slack markup delimiters are escaped; mention parsing, markdown,
link expansion and unfurls are disabled.

Anyone able to read the channel can see those subjects and To addresses. Require
the account's explicit opt-in. Never subscribe all tenants by installing the bot.
Do not backfill history: only non-automated events on confirmed-sent messages,
occurring after the latest enablement and within the preceding 24 hours, qualify.
Future-dated events do not qualify. Pixel loads/link requests do not prove human
reading, recipient identity or a specific person's click. A reply can be from any
matched thread participant; a sent confirmation is not recipient delivery.

## Durable delivery and uncertainty

`glyph_slack_settings` stores owner-scoped consent and pinned destinations.
`glyph_slack_deliveries` references an actual event and derives ownership through
its message, rather than trusting separately supplied owner/message IDs.
The event primary key and conditional claim prevent competing workers from
submitting the same queued event. Claims recheck ownership, consent, eligibility
and current event classification. Disabling/re-enabling creates no replay;
pending work from an older consent is suppressed.

Read-only preflight failures defer work without consuming a post attempt.
Only explicit Slack rate-limit rejections are automatically retried, respecting
Retry-After, with at most eight post attempts. Other explicit rejections are
blocked. Lost/ambiguous responses and interrupted claims are held as uncertain,
never automatically resent. A claimed/in-flight submission can still finish
after opt-out or shutdown. Do not promise exactly-once third-party delivery.
Connection tests are clearly synthetic and durably limited per owner/minute.

## Runtime and release

The production-only worker checks every 30 seconds while the server is running.
Preview never automatically forwards activity or permits enabling a subscription;
its explicit synthetic test remains available to administrators. Existing
Autoscale hosting is unchanged: sleep, restarts and provider outages mean this is
not a guaranteed real-time or always-on delivery service. Queued events expire
after 24 hours. Slack failures must not delay tracking HTTP responses or Gmail.

The additive Slack schema review creates two empty tables and an index. It does
not authorize unrelated constraint replacements or contact-key repairs. Inspect
the full current Publish diff and obtain any required scoped approvals before
release; do not execute production DDL or add startup migrations. The separate
[staged support-key proposal](approvals/sequence-support-keys/README.md) is
review-only and is not authority to apply protected changes.
The runtime role/RLS rollout must explicitly account for these tables; application
owner checks do not prove database-enforced tenant isolation.

## Required verification

- `scripts/tests/slack-alerts.integration.test.mjs`: actual Express routes and
  isolated PostgreSQL; ownership, consent, all signal types, current classification,
  role removal/emergency opt-out, races, duplicate claims, provider errors,
  interruption, constraints and account-scoped counts. Provider writes are mocked.
- `artifacts/glyph/tests/slack-settings.test.tsx`: account-scoped query keys,
  explicit controls, Preview restrictions, disclosure and opt-out after role loss.
- Both suites are mandatory in the test-discovery gate. Keep the existing
  50/100/150/200 test-body guidance; never weaken budgets to accommodate this feature.
- A real synthetic test proves channel posting, not automatic event forwarding.
  Release activation and a real consenting account's activity are separate checks.
