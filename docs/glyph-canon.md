# Glyph product, engineering, and safety canon

Use the [documentation map](index.md) to locate maintained contracts and
[safeguard status](safety-status.md) to distinguish policy from proven enforcement.
Use the [guardrail register](guardrail-register.md) to identify affected contracts,
tests, authority boundaries and release stop conditions before a change.

## CRM terminology and evidence

The [CRM contract](crm.md) preserves the user's exact Leads and Opportunities
terms, including the distinct marketing aliases. Automatic email/booking
classification must disclose signal ambiguity and never infer meeting attendance,
contract negotiation, or Won/Lost. Explicit manual stages override automatic
evidence until reset; mutations remain owner-scoped. Leads are readable across
signed-in accounts under the [shared-record contract](shared-records.md);
Opportunities remain owner-private.
Individual lead entry and CSV import must not invent send/source/consent evidence.
CSV selection and preview are read-only; confirmation revalidates the payload.
Reject invalid batches atomically and skip duplicates without overwriting
existing contacts or their manual CRM decisions.

## Salesforce API target and call budget

The connected Salesforce organization is **`00Diw000005Qdyv`** and its
canonical API My Domain is **`https://connect-flow-3312.my.salesforce.com`**. Treat the
organization ID and hostname as public configuration/identity pins, not
credentials or secrets. Verify both against the currently authenticated
managed connection before provider-backed work. Configure the Salesforce
connector's `instance_url` to this My Domain; its SDK `baseUrl` is the Replit
connector proxy, not Salesforce. Application API calls must use the managed
connector and validated relative `/services/` paths, never browser-supplied
hosts, direct-provider fetches, or instance-host fallbacks. See the
[Salesforce transport and activity contract](salesforce-activity.md).

The user-provided operating budget is **15,000 Salesforce API calls per day
across the shared organization**. Every app, connected integration and
administrator's API use competes for that budget. Glyph persists shared
cooldowns after Salesforce reports quota exhaustion, but it does **not**
currently maintain an org-wide usage counter or enforce a 15,000-call daily
ceiling; a cooldown is not proof that the rolling quota has recovered. Review
the expected calls for every new Salesforce poller, background job and manual
lookup. The CRM mirror, activity-delivery and calendar-conversion workers
currently wake once per minute; the mirror schedules a completed per-object
scan five minutes later. A scheduler check is not an API-call count or a
guarantee of one request per minute. Do not change Salesforce polling cadence
or add retries without reviewing the aggregate quota impact and documenting
the effective schedule.

## Salesforce CRM mirror and Contacted status

The [Salesforce CRM contract](salesforce-crm-sync.md) shares imported Leads and
Opportunities with signed-in users. Within that CRM-status workflow, the only
approved automatic Lead-status change is narrow: actual logged email activity
may advance an unconverted, new/uncontacted Lead to the connected org's
Contacted-equivalent status, and Glyph must display the value Salesforce
confirms. A draft, planned Task, sequence enrollment, pixel or click is not
logged-email evidence. Preserve current qualified/later stages, avoid changing
other fields, and never create records or treat this rule as export consent or
permission to send email. Salesforce activity exports and calendar conversions
are separate approved workflows governed by their own consent and delivery
contracts; this CRM rule is not a complete inventory of Salesforce writes.

## Slack forwarding requires owner-scoped consent

The [Slack contract](slack-alerts.md) governs explicit administrator opt-in for
one's own activity, pinned destinations, privacy limits, approximate signals and
durable uncertainty holds. Installing a connector is not consent for all users.
Opt-out must survive role removal. Background sending rechecks authorization.
Preview never automatically forwards; current hosting does not guarantee delivery
while asleep. Never replay ambiguous posts or weaken tracking/auth boundaries.

The operator-requested [monitors](change-monitors.md) post to their own Discord
webhooks. At the operator's explicit request, security, sign-in, alert and log
cards include full account identity and IP addresses. They never include
secrets, tokens, query strings or message content.

Discord forwarding is a separate, app-wide webhook flow. The app owner has
explicitly authorized automatic forwarding for all accounts. Only new,
non-automated pixel-load, tracked-link and matched-reply events on confirmed-sent
messages may be sent, and only when the server-side
`DISCORD_GLYPH_CHANNEL_WEBHOOK` is valid. At the app owner's explicit request,
each card names the recipients, subject, sender, account, link destination and,
when captured and unexpired, IP address, network, device and classification,
with the interpretation caveat. Never include message bodies, tracking tokens,
link query strings or secrets. Cards in Discord are outside Glyph's expiry,
erasure and access logging.
This is not per-account opt-in. Preview never sends, ambiguous webhook outcomes
are not retried, explicit rate-limit rejections receive bounded retries, and
queued events become ineligible after 24 hours without being physically deleted.

## Anthropic skills run on supplied text only

The [Anthropic skill library](anthropic-skill-library.md) preserves the full
reviewed sales, marketing and small-business source tree, but its original
connector configuration is not enabled in Glyph. A skill receives only the
selected pinned instructions, their local references and text the signed-in user
provides. Source instructions, user documents and generated output are untrusted;
none can grant tool permissions or authorize sending, posting, payment, booking,
CRM changes, code execution or arbitrary network access. Persisted results remain
owner-scoped, and supplied input text is not stored.

## Salesforce activity requires explicit export consent

The [Salesforce contract](salesforce-activity.md) requires owner-specific
administrator opt-in for the native shared connection, conservative email matching,
all-linked-opportunity logging, safe metadata-only payloads and durable receipts.
Connecting Salesforce or viewing shared Glyph records is not export consent.
Never guess between duplicate recipient records or replay uncertain writes.

## Salesforce fields are controlled copy inputs

The [Salesforce personalization contract](salesforce-activity.md) governs
administrator-gated field discovery and reads, sequence personalization and web
compose insertion. Use current readable fields only; escape Salesforce values as
inert text, freeze sequence values per recipient at enrollment, and keep those
resolved snapshots out of shared sequence details. Web compose uses one chosen
record for every recipient and inserts literal editable text. Salesforce read
permission does not establish that a field is appropriate to email: review the
selected fields, recipients and rendered copy. Personalization is separate from
the CRM mirror, Contact imports and activity-export consent.

## Automatic sequences are explicitly authorized, not send retries

The user approved automatic follow-ups from selected Contacts or Salesforce
Leads. The
[Sequences contract](sequences.md) governs this separate app-managed workflow;
Gmail-native compose remains the primary manual workflow. Saving copy does not
send. Enrollment is explicit authorization, matched replies stop later steps,
and uncertain sends must never be automatically repeated.
The designated reviewer may bulk-save schedules only for pending three-step
individual drafts; the owner-scoped update is atomic, increments each revision,
and cannot approve or send. The reviewer may also set only step 2's date across
those pending drafts while preserving its local time and every other step.
Approved drafts remain unchanged.
The reviewer may also append the fixed Frevana signature to pending individual
draft emails only. This preserves existing copy, is idempotent, increments
affected revisions, and never approves, enrolls or sends.
The reviewer may bulk-approve a displayed snapshot of pending drafts in the
published app after confirming review and permission to contact every listed
lead. Approval uses each saved revision and the existing per-draft checks.
Approvals are sequential and attempt every draft in the reviewed snapshot once,
continuing after individual failures for any reason and reporting each issue.
They never automatically retry and are not atomic as a group; completed
enrollments remain active. Manual stop and leaving the page stop later requests.

Named personal tracking groups may aggregate selected, already-approved
individual sequences for their owner. The owner may explicitly start or stop
the currently saved group membership from its report. Controls require the
current group revision and are atomic with sequence workers and membership
edits. Start activates only non-archived member sequences with existing active,
paused or processing enrollments and resumes paused enrollments; it never
resumes `needs_attention` or terminal enrollments, approves drafts, or adds
recipients. Stop pauses eligible member sequences and active enrollments while
leaving processing sends unchanged. Due messages may be sent automatically
after Start under existing pacing; Gmail submissions already in progress cannot
be recalled. Group controls never reparent enrollments, rewrite copy or
schedules, change reply stopping or limits, or alter message history. Only the
owner can read or edit the group and its private aggregate signals. The
underlying signed-in sequence directory remains shared. Membership changes
retain past associations; each individual sequence belongs to at most one
current group per owner.

The owner may also explicitly start or stop an automatic individualized cohort
from its report. Cohorts derive membership from approved intake records instead
of a saved group revision. The same safety rules apply: owner-scoped atomic
updates, no resuming uncertain or terminal enrollments, and no change to an
enrollment's next step, copy, schedule or reply suppression. Never resend a
confirmed step.

## Authentication is not mailbox authorization

The [authentication contract](authentication.md) governs managed Clerk sign-in,
base-aware callbacks, separate environments and embedded-preview handoff.
Use explicit Glyph account language, not copy that implies Google sign-in grants
mailbox access. Gmail/Calendar permissions are a separate opt-in.
Embedded sign-in/sign-up opens the current app in a user-activated standalone tab
without forwarding query strings, hashes or authentication state. Preserve managed
Clerk wiring and independent server authorization; never bypass auth, copy
credentials between environments or weaken security policy to resolve a 403.
Diagnose the failing environment and OAuth flow before attributing a Google error
to an unrelated client's consent configuration.

## Claude's MCP connection is account-bound and scope-gated

The [Claude MCP contract](claude-mcp.md) defines a separate OAuth connection to
Glyph's hosted Streamable HTTP server. Require explicit consent, S256 PKCE and
opaque hashed/revocable tokens tied to the signed-in Glyph account. Expose only
the read tools and access boundaries already granted by the
[shared-record contract](shared-records.md); owner-private Opportunities stay
private. MCP never grants mailbox access, Salesforce writes, sending, enrollment,
booking or external MCP-Rib forwarding. Shared sequence tools must not expose
recipient-specific resolved snapshots. MCP must never delete Glyph records or
files; even OAuth revocation retains the grant row rather than removing it.
Read-only MCP tools may expose an account's own sent-message event metadata and
confirmed booking time, but never message bodies, subjects, clicked URLs,
credentials or another account's activity. A separate
`glyph:sequence:enrollments:read` consent may expose shared sequence enrollee
names, email addresses and statuses; it never exposes resolved recipient copy.
Open and click signals stay labeled approximate.
Production connection instructions are
not evidence that the current deployment or database schema is ready.

Frevana's company research is a separate, owner-enabled external-worker flow
under the [company research contract](company-research.md). Glyph discovers
companies and persists work; **Frevana must be online, claim the job, perform
research and save results**. Queueing or listing a job, enabling automation, or
seeing research tools in an MCP inventory is not evidence that research ran.
Only the explicitly documented Frevana client profile receives the research
scope by default; client name and loopback callback are self-asserted metadata,
not identity proof. Keep explicit owner consent, claim/idempotency rules,
per-account job privacy and the boundary that research cannot modify
Salesforce, outreach copy, enrollment, sending or company profile fields.

## Email conversation invariants

Email lists group owner-scoped correspondence using mailbox-sourced RFC message
references, never matching subjects or names. Correspondence is chronological;
conversations sort by their latest message, not their latest tracking request.
Each message retains its original signal history and URL. See
[conversation rules and rollout](email-conversations.md) for missing ancestors,
bounded historical header recovery, ownership enforcement and release safety.

## Labeled Gmail correspondence and contacts

Follow [Gmail label imports](gmail-label-import.md) for owner-scoped automatic
imports from the `Glyph` label, contact identity fields, deduplication, polling
budgets, preservation of imported history, and the prohibition on retroactive
tracking claims. Removing a label is not permission to erase stored records.

## Database data-loss prevention

The [database safety canon](database-safety.md) is mandatory for schema and data
changes. Version schema reviews, run `pnpm check:database`, prohibit destructive
or opaque SQL plans by default, and follow expand/migrate/observe/contract.
Replit Publish alone applies managed-production schema changes: no direct
production push, custom migration runner, startup DDL, or deploy-build DDL.
Before a schema-changing release, review Publish's actual diff and require
verified target-specific recovery and isolated-clone rehearsal evidence. A
development checkpoint, static lint pass, or nonempty review field is not proof
of a restorable production backup. Never overwrite production with development
data to solve drift. See the dated [audit](database-safety-audit-2026-11-08.md)
for inspected evidence and limits.

Follow [database deletion protection](database-deletion-protection.md) for the
approved block-deletion/allow-updates policy, retained-state behavior and exact
activation boundary. Production restriction and operation-specific two-person
approval remain unfinished; documentation and permission tests do not activate
either safeguard.

This document records the product rules and guardrails future changes must
preserve. Read it before changing tracking behavior, Gmail access, ownership,
event storage, notifications, test policy, or production operations.

`README.md` introduces the product and setup; it must not invent capabilities or
turn audit results into production guarantees. `replit.md` is the short,
workspace-facing entry point. This canon governs durable
product and safety decisions; `docs/testing-canon.md` specifies the automated
test gates and evidence. Read code, the database schema, and OpenAPI before editing:
if they disagree with this document, do not guess which is current. Verify the
behavior, resolve the discrepancy, and update this canon, the relevant contract,
and tests together. Dated audit reports are historical evidence, not current
product policy.

The optional rich web composer, private attachments, delivery limits and its
regression checks are specified in [web-composer.md](web-composer.md).

## 1. Product intent and supported workflow

- The product is Glyph. A _glyph_ is the tracking pixel, not a contact identifier.
- The primary experience is the desktop Gmail browser extension. It augments
  Gmail's own rich-text compose. Gmail retains ownership of Send, keyboard
  shortcuts, and Undo Send. The web app is the connection, installation, settings,
  and reporting companion. The web composer is secondary.
- The Gmail extension supports up to 100 unique recipients across To, Cc, and
  Bcc in one rich-text compose; duplicates and unsupported layouts fail safely.
  That shared message has one pixel and shared tracked links, so its signals are
  aggregate and cannot identify which recipient acted.
- The secondary web composer also supports up to 100 unique To, Cc and Bcc
  recipients, with explicit role lists in drafts and send confirmation. Shared
  tracking remains aggregate; Bcc must never be promoted into To or Cc headers.
  A single intended recipient still does not make a pixel or click a verified
  human action. Plain-text Gmail mode cannot carry a tracking pixel.
- Each Glyph user can authorize one personal Gmail mailbox matching a verified
  email on their Glyph account. Mailbox switching and send-as aliases are not
  supported. A recipient can use any email service. Preserve the original
  shared connector only for its verified owner until personal OAuth migration.
- Google Calendar free/busy is a separate, explicit per-user authorization.
  Request only Google's `calendar.freebusy` scope in addition to that owner's
  Gmail scopes. Read only the primary calendar's busy ranges; never fetch event
  titles, descriptions, or guests. Persist the owner's custom weekly hours and
  time zone. Suggestions are not reservations.
- Recipient-bookable links require a separate, explicit opt-in for
  `calendar.events.owned`, with clear disclosure that Google grants broader
  create/change/delete ability on owned calendars. Glyph uses this permission
  only to create one event on the primary calendar after a recipient submits
  their name, email, and explicit confirmation. GETs and link scanners must never
  create events; invitations go through Google Calendar with `sendUpdates=all`.
  Use hashed, expiring, one-time offer tokens; do not log tokens or store raw
  guest identity in Glyph's booking record. Recheck hours and free/busy at submit
  time, block overlaps with other Glyph bookings, and state that direct Google
  Calendar edits can still race the recheck.
- New booking titles must be **[guest's name] - Frevana**. Default unsaved
  schedules to `America/Los_Angeles`; show recipient times and confirmation emails
  in Pacific time with DST handling, without changing existing instants or
  overriding saved custom schedules. Do not silently modify historical events.
  Queue one confirmation email addressed to both organizer and guest in the same
  transaction that records booking completion. Encrypt temporary recipient
  details with owner-and-booking-bound authentication and clear them after send.
  Claim pending deliveries atomically; reconcile sending/uncertain outcomes by
  stable Message-ID, never automatically repeat an ambiguous send. Do not treat
  Google API acceptance as proof of inbox delivery.
- Calendar sharing must work inside Gmail compose, not only the secondary web
  composer. Keep its controls outside the outgoing message; only an explicit
  Insert action adds selected links or times. Preserve Gmail Send and the current draft.
  Distinguish approved OAuth scope from a verified free/busy request. Show
  actionable provider failures without logging raw provider bodies or erasing
  a working Gmail grant solely because Calendar rejected a request.
- Require Clerk sign-in for `/app`, `/email` (and `/emails`), `/contacts` and
  contact details, `/companies` and company details, `/library`, `/availability`,
  `/activity`, `/settings`, `/settings/admin`, and `/gmail`, with account-data APIs independently enforcing
  authentication and owner scope. After sign-in or sign-up, send users to the
  Gmail instructions at `/gmail`. Keep `/` as a public, static landing page.
- Do not import legacy Frevana/QBR/NaturalQuoteTracker contact IDs or
  NaturalQuoteTracker domain concepts into Glyph's message, owner or event
  model. Frevana is used only in the explicitly documented Salesforce My
  Domain, company-research client and booking/sequence branding; it is never a
  substitute for Glyph user or record identity.

## 2. Truthful tracking and status semantics

- A pixel signal means Glyph received an eligible pixel request and committed an
  event. It is **not** proof that a human opened or read a message, who fetched it,
  or how many distinct people saw it. Image proxies, caching, sender previews,
  forwarded mail, security scanners, and clients that block images affect results.
- Count pixel requests, not inferred opens. Each eligible request admitted by the
  persisted safety budget is a separate event; repeat loads are not silently
  collapsed into a unique-person count. A source may be labeled as an image proxy
  or suspected automation, but source classification is a request-metadata
  heuristic, not trustworthy identity verification.
- A tracked-link signal means Glyph received a redirect request. Link scanners,
  previews, forwarding, and automation can generate it; it does not prove a
  recipient intentionally clicked.
- Enforce message-scoped PostgreSQL budgets across API instances: pixel loads
  120 per 60-second window and 2,000 per UTC day; clicks 300 per 60-second window
  and 5,000 per UTC day; Gmail Sent reconciliation one request per 5-second
  window and 50 per tracked message per UTC day. A rate-limited pixel still
  returns the transparent image and a rate-limited link still redirects, but no
  extra activity event is recorded and no extra Sent scan is triggered. High
  volume bursts can therefore be undercounted; never label them as recorded.
- Sent, pixel, click, reply, automated, held/uncertain, and failed are independent
  states/signals. Never infer a pixel open from a click, send, reply, or elapsed
  time. Never create or backfill opens to make the interface appear consistent.
- A prepared draft is not sent. A button click is not proof of send. Confirm a
  native Gmail send from its verified Sent copy and marker; reconcile uncertain
  sends by RFC Message-ID. Do not automatically retry a possibly accepted send.
- Commit a verified sent-state transition and its one Sent activity event in the
  same PostgreSQL transaction. Web sending must claim the exact draft contents
  used to render the message; concurrent edits or a second send must not send a
  stale snapshot or produce duplicate sends.
- Explain proxy, cache, scanner, and blocked-image caveats wherever signal counts
  could otherwise read as verified human behavior. Do not market these events as
  guaranteed read receipts.

## 3. Data ownership, privacy, and persistence

- PostgreSQL is the system of record for message/draft data, recipient and body
  stored for tracked messages, pixel and link tokens/destinations, send/open/click/
  reply events, event read state, and account preferences. The UI derives activity,
  summaries, and counts from those records. Do not fabricate, hardcode, cache as
  authoritative, or re-create sample messages or engagement in a response.
- Sign-in is required before private dashboard pages or account-data APIs are
  viewed. Associate messages, links, events/activity, settings, and Gmail sync
  state with the authenticated Clerk user ID. Derive ownership from the validated
  session on the server; never accept a client-supplied owner ID as authority.
  Test cross-owner denial and rightful-owner success against PostgreSQL.
- Leads, Contacts, Companies, Library contents, and Sequences are deliberately
  shared for viewing across all signed-in accounts, not publicly. Follow the
  [shared-record contract](shared-records.md): ownership still governs writes,
  enrollment and sending, while private correspondence stays private.
- The public landing page may contain static copy only, not account activity or
  another user's data. Static UI copy and documented first-use preference
  defaults are not activity data.
- Persist native recipient roles privately and verify them against the sender's
  Sent copy. Match replies from every original participant; never disclose Bcc
  addresses in public tracking URLs or notification/activity payloads.
- Personal Gmail grants belong to the server-authenticated Clerk user. Store
  refresh/access tokens only as authenticated ciphertext in PostgreSQL, never
  in browser/extension storage or logs. Bind OAuth state to the owner, session,
  canonical origin, expiry and PKCE verifier; make callback claiming single-use.
  Disconnect and a newer authorization attempt must invalidate in-flight older
  callbacks. Verify the Google profile and matching verified Clerk email before
  saving a grant. Pin each owner's mailbox binding across reconnect/disconnect.
- The old project Gmail connector is a shared server resource, not per-user
  OAuth. Retain its exact verified-owner checks during migration. Once a
  personal connection row exists, revoked or disconnected personal access must
  never fall back to this shared connector. Verify Gmail compose `From` against
  the signed-in owner's selected connection. Never accept client owner IDs.
- Treat a mailbox reconnect or account switch as an authorization boundary.
  Revalidate the current Gmail connector identity and provider profile before
  sensitive mailbox work; fail closed if either is unknown or changes during
  verification. Scope authorization, Sent-candidate, and reply-metadata caches
  to both the connector identity and mailbox identity. Never log or persist the
  mailbox identity as operational diagnostic data, and never reuse cached
  authorization or message metadata across identities.
- Public tracking routes are intentionally unauthenticated so a recipient's mail
  client can fetch the pixel or redirect a tracked link. Accept only valid,
  high-entropy opaque tokens that resolve to the specific stored tracking record.
  Keep public responses narrow: no message bodies, recipient addresses, owner IDs,
  or other-account data.
- The health check, sign-in/sign-up, and Clerk frontend API proxy are public
  protocol or availability surfaces; keep their responses limited to their
  purpose. Recipient `/book/:token` pages and booking APIs are also intentionally
  public, limited to the opaque offer and explicit recipient-confirmation flow;
  no booking side effects on GET. All other account-data reads and writes require
  a signed-in session.
- Administration lives under Settings at `/settings/admin`; `/system` redirects
  there for existing bookmarks. The Settings link is only a visibility hint.
  The server authorizes every system-data request using a verified Clerk email
  and either the `GLYPH_ADMIN_EMAILS` allowlist or membership in the fixed
  `GLYPH_ADMIN_EXISTING_USERS_BEFORE` cohort (trusted Clerk account creation time
  strictly earlier than the configured ISO timestamp). This cohort implements the
  owner's grant to all existing accounts, not automatic administration for new
  signups. Never derive the cutoff from startup time, client input or local user
  metadata. Missing/invalid timestamps do not grant access. Remove the cohort
  setting to revoke the batch grant; use the email allowlist for later explicit
  grants. Each Clerk environment resolves its own identities; no production
  credentials or user records are copied into development. Never trust client-side email checks or accept a
  client-supplied role. Keep system metrics aggregate-only and do not expose
  message bodies, recipient lists, IP addresses, or full user-agent strings.
- System login metrics count unique Clerk sessions observed by Glyph after a
  signed-in account opens the app. They are not a complete count of Clerk sign-ins
  and must be labeled accordingly. Persist deduplicated session observations and
  authenticated denied-admin attempts in PostgreSQL; store only a one-way
  session fingerprint for deduplication.
- Settings includes an owner-private account security view at `/settings`.
  The authenticated `/api/glyph/security` API reads paginated session history
  directly from Clerk and reports primary-email verification, MFA, concurrent
  sessions, current-session impersonation, the owner's observed admin denials,
  and unrevoked MCP grants with unexpired refresh authorization. Security reads
  never revoke sessions, change credentials or alter provider settings.
  IP addresses are displayed only to that account from Clerk's latest session
  activity, never collected from caller-supplied forwarding headers or persisted
  by this account-security view. They are not guaranteed original login IPs; missing provider data
  remains unknown. Provider retention limits historical coverage. This view
  does not implement failed-sign-in/change-event ingestion, automatic takeover
  detection, breach detection or security alert delivery. Review indicators
  are not evidence of a confirmed hijack. Do not expose owner-private session
  history or IP addresses through shared records, MCP, or aggregate admin metrics.
- Raw client IP addresses and full user-agent strings may be persisted only for
  tracked open and click events, as described in
  [tracking data governance](tracking-data-governance.md): encrypted,
  owner-scoped, expiring (30 days by default) and never logged. Keep request IDs for
  operational correlation, but do not log email addresses, body text, complete
  Gmail headers, pixel/link tokens, cookies, access tokens, or credential-bearing
  URLs. Sanitize paths before logging them. Never serialize raw exception
  messages, stacks, SQL, parameters, provider responses, or nested causes; log
  only fixed error classifications and safe operation context.
- Keep private configuration and repository metadata out of public serving,
  including `/.env`, `/.git/config` and `/package.json`. Invalid bearer tokens
  and caller-supplied owner, Clerk or test-identity headers never establish a
  session. Preserve published-smoke negative controls for these boundaries.
  Reject recognizable credentials in public build artifacts without logging
  matches; a clean pattern scan is scoped evidence, not proof of secret absence.
  Production static serving uses explicit public root files and supported asset
  types, not arbitrary files found in the build directory. New public file types
  require deliberate allowlist review and route-delivery tests.
- Browser-extension storage may hold its selected Glyph origin, non-secret
  preferences, poll cursor, and notification deduplication state. It must not hold
  Gmail passwords, OAuth/access tokens, Clerk session cookies, or API credentials.
  Use workspace-managed secret handling for server credentials.
- Removing an unsent web draft archives its row rather than physically deleting
  it or its dependent history. Archived drafts must be excluded from active
  messages, activity and contact views, and rejected by stale edits/send claims.
  Superseded link rows remain stored but their tokens must no longer redirect;
  unchanged active links retain their immutable token/destination mapping.
- Retire unused valid attachment records without erasing their bytes. Count saved
  and retired attachment metadata toward the owner's 100-file/100-MiB retention
  budget; removal does not free that budget. Invalid rejected upload bytes are
  cleaned up while their retired metadata remains. Expire retained OAuth states
  and clear their verifiers on invalidation/consumption; never restore replay.
- Foreign-key cascade definitions do not authorize routine physical deletion.
  Destructive exceptions require the designated two-person policy and supported
  operational process. No automated message-retention purge, retention window,
  data-export contract or compliance certification is promised.
- **Casing across boundaries:** PostgreSQL table/column identifiers use
  `snake_case`. Drizzle's TypeScript property names, server-side TypeScript,
  OpenAPI JSON property names, and frontend API models use `camelCase`. Drizzle
  maps the storage spelling to the TypeScript property; do not snake-case JSON
  payload keys or leak physical database column names into UI code. External
  provider payloads keep the provider's own documented field names. Enum values,
  SQL expressions, CSS/data attributes, and machine-readable identifiers are not
  property names and may legitimately use underscores. Test schema mappings and
  API property casing when changing these contracts.

## 4. Gmail extension, permissions, and content handling

- Keep the native Gmail interaction small and explicit: inspect the selected
  compose's recipient, subject, body, and links only as needed to prepare tracking
  after the user acts. Do not crawl the mailbox or read unrelated messages through
  the compose integration.
- The extension trusts only the exact published origin
  `https://glyph.rocks`; its endpoint cannot enroll itself or claim a
  different trusted identity. Do not accept user-entered, preview, custom, or
  suffix-matched hosts. Never take a bridge origin from an email, message body,
  tracking destination, or untrusted API response. Changing this allowlist is a
  security-boundary change requiring review, an extension version update, exact
  manifest permission changes, and regression tests.
- Request optional host access only for the exact published Glyph origin. Keep
  the popup policy, background origin check, and manifest host permission aligned.
  Do not request all-site access, broaden permissions, add a remote-code
  pathway, or expose a new extension message command without a documented need
  and review. On update or browser startup, unregister stale dynamic bridges,
  revoke untrusted optional host permissions, and clear their connection and
  notification state before any bridge can send compose data.
- Reuse the open, same-origin, signed-in Glyph tab as the session bridge. Browser
  cookies stay in the browser and credentials never move into extension storage.
  Keep the bridge and background messaging guarded against extension reloads,
  missing receivers, closed channels, and stale Gmail tabs.
- Never intercept Gmail's native Send or cancel it as a tracking recovery
  mechanism. When the extension context is lost, remove only Glyph-generated
  markup when safe and give a clear, draft-preserving manual recovery path. Do not
  silently replace user-edited links, body text, formatting, or recipients.
- Add Glyph once per Gmail draft: ordinary body edits and availability insertion
  must retain existing tracking and automatically refresh copy and links after
  a short pause. Keep one compose identity and one footer; never wrap tracking
  redirects recursively or apply an asynchronous response to a changed draft.
  Sender, recipient, subject and tracking-option changes require explicit
  re-confirmation. Failures must disclose unsynchronized edited links, preserve
  existing copy and never trigger Send. Installed extensions need an update
  separately from the web app.
- Escape message content when constructing HTML. Validate tracked destinations
  as safe HTTP(S) URLs; reject credentials and unsafe/malformed destinations. Keep
  the original destination tied to its stored token. Valid active links still
  redirect when tracking is disabled or the event budget is exhausted; never
  present that redirect as a committed event. Invalid or retired tokens must
  not redirect.
- Keep generated extension build output distinct from source. Updating the
  workspace does not update an already installed extension; communicate when a
  new package and Gmail-tab reload are actually required.

## 5. Gmail sync, replies, quotas, and notifications

- Verify sent messages against the connected mailbox's Gmail Sent. Native
  confirmation searches from the day before the oldest pending draft and resumes
  Gmail's opaque page cursor across requests and instances, with at most five
  candidate reads per pass. Advance only after a full page is checked; preserve
  the cursor on partial/failing reads and restart an expired cursor from the first
  page. Keep the existing exact mailbox, recipient, timestamp and glyph-marker
  checks. A Send click never confirms delivery, and a preview token cannot be
  repaired by pointing it at production after the email was sent. Label an
  unconfirmed native draft “Awaiting Gmail Sent verification”; do not imply that
  it was not sent before the matching Sent copy is found.
- Reply matching is provider-independent: match the reply's actual sender against
  the original recipient and standard `In-Reply-To` / `References` identifiers.
  Do not rely on a Gmail thread ID or subject line, and do not restrict the
  recipient to Gmail.
- Inspect reply headers only. Do not download reply bodies or attachments or mark
  received messages read. Exclude automatic replies, sender follow-ups, and
  delivery reports. A bounce-reporting feature is not implemented; do not imply
  that a bounce is a tracked reply.
- The current reply scan is bounded to the newest 100 received messages within 30
  days. Surface a partial scan or provider failure as partial/unknown; never turn
  one into a confident “no replies” result. Preserve already matched replies when
  later pages fail.
- Mailbox-read capacity is shared within each connected Gmail account. Serialize
  reads, respect provider `Retry-After` and permission errors, make no uncontrolled
  retries, and keep send retries disabled. Cooldowns currently live in process
  memory; do not claim they survive an API process restart unless persistent
  storage and restart tests are added.
- Timed mailbox reads must forward cancellation through the real provider
  transport and response body, including the legacy connector's fetch adapter.
  Never simulate cancellation by abandoning an active operation, extend this
  read timeout to sends, or claim it bounds ownership checks or the whole request.
- Notifications reflect persisted eligible event types and the user's individual
  preferences. Browser alarms/notifications require a live browser context and
  signed-in connection tab; offline or throttled polling can delay alerts. Do not
  promise browser-notification delivery while the browser is closed.
- Explicitly opted-in server email alerts work without a browser while the API
  server is running. Send only from and to the owner's verified Gmail mailbox,
  respecting open/click preferences. No historical backfill or known-scanner
  alerts; one email per tracked message and signal type, at most once per minute
  per owner, with a 24-hour queue lifetime. Reply alerts remain in-app only.
  Retain durable claims and RFC Message-IDs; uncertain sends are reconciled
  through that owner's Sent mailbox, never automatically resent.

## 6. Environment, origin, and release safety

- `https://glyph.rocks` is the canonical production origin, chosen for
  deterministic setup and operations. New user-facing setup links, extension
  connections, and tracking workflows use it. Treat `glyph-mail.replit.app` as a
  compatibility alias, not an interchangeable primary. Preserve existing token
  URLs and alias response protections; do not rewrite already-sent emails or
  silently migrate sessions/OAuth callbacks between origins.
- The published smoke primary must be `https://glyph.rocks`; the app constant,
  extension permission policy and smoke primary must agree in a contract test.
  Alias compatibility checks remain required, not a second canonical workflow.
- Use a stable published HTTPS origin for new real sends, connection, redirects,
  pixels, and reporting. The extension connection, server-approved tracking URLs,
  and dashboard must refer to the same deployment origin.
- Do not enable blanket Express proxy trust. Resolve the public request origin
  from one validated forwarded host/protocol value, or the direct Host header
  when no forwarded host exists. Reject comma-separated or duplicate forwarded
  values for browser writes and Clerk proxy requests. Require the browser Origin
  to exactly equal the normalized request origin; do not use the first value in
  an ambiguous header list.
- Production browser writes and Clerk proxy requests allow the verified
  `glyph-mail.replit.app` and `glyph.rocks` hosts. Any additional custom domain
  must be explicitly allowlisted. Regression tests must cover direct and
  forwarded origins on every allowed host, preserve that host in Clerk's proxy
  URL, and reject HTTP, lookalike hosts, and ambiguous forwarding. After publishing,
  verify Clerk assets and sign-in on each production domain; preview alone
  cannot validate the production-only proxy.
- Keep Clerk proxy responses bounded: stream responses with known lengths,
  buffer chunked responses only up to the configured cap, and return controlled
  timeout/overflow/upstream-failure responses. Preserve bodyless HEAD/204/304
  behavior and verify actual published Clerk assets before changing those limits.
- Production HTML must be delivered by the header-capable web service, not
  headerless static hosting. API headers, `.replit` configuration, and HTML meta
  tags are not evidence of document protection. Preserve the production GET/HEAD
  HTTP build gate and the contract guard against reverting to static serving.
- Browser security guardrails: require the unambiguous CSP
  `frame-ancestors 'none'; object-src 'none'; base-uri 'self'`, `X-Frame-Options:
DENY`, MIME sniffing protection, strict-origin referrer policy, disabled
  camera/microphone/geolocation, and no-store documents. Duplicate critical CSP
  directives must fail verification. Hashed assets may retain immutable caching.
- Production documents also deny inline event-handler attributes with
  `script-src-attr 'none'`. Keep the stricter script-source candidate in
  report-only mode until sign-in, OAuth, booking and extension compatibility
  are verified on both published hosts. Report-only is not enforcement; do not
  send token-bearing document URLs to a new CSP-report collector.
- Render stored email HTML in read-only views through the inert-node, tag,
  attribute, URL and style allowlist; never pass mailbox HTML to
  `dangerouslySetInnerHTML` or load the rich editor just to display a message.
  Load the composer/editor only after the user opens compose, edit or reply.
  Preserve those boundaries with real-renderer security tests and the release
  route-chunk/size gate.
- Keep API bundler externals limited to concrete runtime boundaries used by the
  current server build. Development source maps retain source text for useful
  stack traces; production maps retain mappings but must omit `sourcesContent`.
  The production artifact build must assert this policy and fail closed.
- Database security activation requires structural RLS and runtime-permission
  preflights plus actual cross-owner execution tests. Publish does not transfer
  dependent roles/functions or FORCE RLS. Do not enable default-deny policies
  before trusted owner context and narrowly scoped public/background access
  are implemented. See [security activation](security-activation.md).
- Migrated owner-scoped data modules must use the shared transaction boundary,
  not import the raw database/pool, construct another SQL client or dynamically
  bypass the boundary. Keep the actual lint negative controls in the release gate.
  Signal summaries and link counts require an explicit owner and join through
  owned, non-archived messages, even when a caller already checked message IDs.
- Finish owner-scoped database work before provider I/O. In particular, commit
  invalid-upload quarantine before object cleanup; a cleanup failure must remain
  explicit and must not make invalid bytes downloadable or attachable again.
- Release safetyrails: run anonymous delivery and denied-write probes through
  `pnpm check:published` against both verified
  HTTPS origins. Every app document must pass GET and HEAD policies; public
  responses must retain at least one year of edge HSTS. An unhealthy primary must
  not skip the alias, and either failure must fail the overall result. Retain
  per-origin timestamped evidence; never mark the gap closed from workspace
  checks or a successful publishing status alone.
- Keep Vite Preview separate from the production framing ban. Preserve `/api`
  routing, public token endpoints, deep links, missing-asset errors, and extension
  ZIP delivery. Do not add a restrictive script CSP or Clerk authorized-party
  rule until supported preview and production/custom-domain browser flows have
  been verified. This minimal CSP is not comprehensive XSS protection.
- See [HTML header delivery](html-security-header-delivery.md) for the serving
  decision and release evidence boundary; [testing canon](testing-canon.md) defines
  the enforced tests and external smoke configuration.
- Never use a preview, local, temporary, or one deployment's origin for a message
  sent from another deployment. Do not repair an already sent message by editing
  its pixel host: its token and event live in the original environment's database.
- Keep development and production messages, connector state, and PostgreSQL data
  separate. Automated tests use isolated schemas/local routes and controlled
  provider mocks. They must refuse to run destructive fixture setup against
  production. Never seed, clean, backfill, or reset production records as a test.
- Do not send real email, request a customer's pixel, change production records or
  schemas, alter Clerk configuration or publish unless the user explicitly
  authorizes that specific action. Never print or log secrets, even when an
  operational action is approved. A local HTTP/GIF success and a
  simulated connector response do not prove Google's live image proxy fetched the
  published pixel.
- Use a deliberate controlled sender/recipient release smoke check for real Gmail,
  a freshly published extension, and recipient-side pixel/click/reply behavior.
  Record release, UTC observation window, outcome, and regression evidence only;
  do not put addresses, body text, tokens, cookies, or credentials in the release
  log.
- “Less than 1% regression” is a measured release outcome, not a test-coverage
  threshold. Use `confirmed releases with a regression / observed releases` and
  a consistent observation window. Record results in the
  [regression release log](regression-release-log.csv). With insufficient
  evidence the rate is **unknown**, not zero.

## 7. Test guidance (adapted from the supplied checklist)

### Business truth and structure

1. State the business rule a test proves in its name or short description.
   Prefer user-visible outcomes and durable invariants over private implementation
   details.
2. Use Arrange–Act–Assert: minimal realistic arrangement, the operation under
   test, then its outcome and important invariants. A test normally has one act,
   one focused fixture, and one assertion cluster. A multi-step sequence is valid
   only when the business rule itself is sequential, such as compose → send
   confirmation → pixel → click → reply.
3. One test should have one reason to fail. More expectations are appropriate
   when they prove the same rule (for example, a reply is recorded once and does
   not fabricate an open). Split unrelated outcomes, second fixture concerns, or
   a second external mock into separate cases. More than three to five assertions
   with independent reasons to fail is another signal to split.
4. A bug fix starts with a focused failing regression case. Keep the test after
   fixing the bug. Snapshot only stable business semantics, not volatile
   implementation output.
5. Name the invariant and make failure messages point to what rule broke. Avoid
   generic names such as `works`.

### Size and I/O boundaries

- **Unit tests:** default choice for pure logic; at most **50 lines per test
  function**; one act, no filesystem/database/network I/O; keep assertions to the
  outcome plus a small number of related invariants.
- **Contract tests:** at most **100 lines per test function** for one module,
  adapter, or source/runtime contract.
- **Integration tests:** one behavior across a real boundary (PostgreSQL, HTTP,
  or provider adapter); at most **150 lines per test function**; use a
  purpose-built fixture instead of a kitchen sink.
- **End-to-end tests:** keep scenarios few and focused, at most **200 lines per
  test function**. Test the user-visible journey and one high-risk edge
  separately instead of making one mega-script.
- Lint enforces these four size budgets. Reusable fixture helpers should be
  extracted; any longer helper exception must state why inline.
- More than one separate issue, fixture focus, or assertion cluster is a signal
  to split. If a fixture needs more than three domain objects, reduce it, extract
  a named reusable builder, or split the scenario.
- Unit tests must not hide I/O or depend on environment, provider, current time,
  filesystem state, ordering, or random values. Use controlled clocks and fixed
  fixture data. Tests that intentionally execute real app code may retain the
  app's secure token-generation behavior but must assert relationships and public
  outcomes, never a particular random token.

### Coverage selection and test pyramid

- Use many fast unit tests, fewer real database/HTTP contract tests, and only a
  small number of full journeys. Prioritize owner isolation, send uncertainty,
  origin separation, data integrity, quota failures, and partial reply progress
  over a vanity percentage.
- Cover boundaries and properties of Glyph's actual contracts: valid/invalid
  origin forms, first/repeated/disabled pixel requests, one versus unsupported
  recipients, ownership mismatch, duplicate sync, schema constraints, and
  parseable standard email references.
- NQT-specific slab/bundle/DEN/QBR formats, deterministic production IDs, and
  thresholds do **not** apply to Glyph. Test opaque-token validity and isolation;
  never replace high-entropy production IDs/tokens with predictable IDs for
  convenience.
- Keep line/branch/function thresholds and the explicit critical-source
  inventory. If a critical source is renamed or added, update the inventory and
  prove a missing-source report still fails. Report selected-source coverage as
  selected-source coverage—not whole-app coverage.

### Contracts, observability, and safety

- Use real isolated PostgreSQL for database contracts. Check schema, uniqueness,
  foreign keys, cascades, transaction boundaries, owner predicates, and one stored
  event for one accepted state change. Test a trigger only if the product actually
  uses one. Do not replace database tests with an in-memory database fake.
- Keep every declared CHECK, primary key, secondary index and foreign key in the
  semantic catalog manifest. Verify ordered columns, uniqueness, target/actions,
  validation and partial predicates, not just names. A same-named weakened
  definition must fail readiness; public probes must not reveal catalog details.
- Test service/API shapes at their boundary. Stub a third party at its connector
  or transport edge, not the adapter or application code being verified. No
  automated test may send a real email or call production Gmail.
- Make critical signals observable: assert persisted outcome and event type,
  request correlation on failures, partial-scan status, and useful error
  reporting. Assert that logs omit PII and credentials; do not treat a successful
  response as proof a database event committed.
- Every fixture uses valid current Glyph schema and the smallest plausible slice.
  Keep identity, sent status, tracking flags, token ownership, and reference
  headers realistic. Test cleanup may drop only its uniquely named isolated
  schema.
- Run the narrow focused test while developing, then the complete matching gate
  once per coherent change. Never silently skip, quarantine, or weaken a flaky
  safety test to restore a green check.

## Private foundational documents and sales assets

The [Library contract](library.md) governs `/library`: account-private files,
direct-to-storage uploads, size-verified generation pinning, foundational and
sales categories plus the Inbound Copy, Outbound Copy, Sequitor Copy and Other
cohort types, same-origin authenticated mutations, private previews and forced
downloads. Library access must not depend on Gmail connectivity. Previews must
use owner-authorized immutable bytes; render text as inert text and PDF pages
locally to canvas with a bundled worker (not a sandboxed native-PDF iframe),
allowlist raster image formats, and never embed SVG or use a remote viewer for
private files. Unsupported formats remain downloadable. Do not auto-promote mail
attachments into library assets or turn private storage paths into public URLs.
Size verification, generation pinning and inert rendering are not malware
scanning, sensitive-data redaction or content disarm/reconstruction. Do not label
uploads clean or sanitized, or send private bytes to an external scanner/viewer,
without an explicitly designed and authorized processing boundary.

## Companies and social profiles

Company views follow [the Companies contract](companies.md): derive exact
business-domain groups from the owner's contacts, exclude recognized public
mailbox providers, label suggested websites, and never invent company identities
or social profiles. Last-contact dates use stored communication, not engagement.
Social links open the saved external profile in a new tab; no feed is embedded.
Links are manually supplied and are not independently verified. No automatic
social-profile discovery, social API feed or TikTok support is implemented.
The API validates profile count, unique platforms, URL length and HTTPS
host/platform pairing. PostgreSQL also rejects malformed entries and
unsupported/mismatched platform URLs; this constraint must be separately
published and verified in production.

### Company research boundary

Frevana's matching MCP registration defaults to the
`glyph:company:research` permission to discover and claim its account's
company-research jobs and save findings. Other clients keep research optional.
The default matches the exact registered client name `Frevana MCP Client` and
its sole redirect URI `http://localhost:10222/callback`; dynamic OAuth metadata
is self-asserted, so this is a convenience profile rather than cryptographic
client identity. Consent still names the scope and requires explicit owner
approval. Existing grants never gain research automatically. The
initial enabling baselines existing companies without automatic backfill before
returning enabled. Glyph's server-side detector checks every five seconds and
queues new company identities independently of MCP polling; existing companies
need explicit requests. Frevana must still run a worker to consume those jobs.
Non-Frevana clients without research access may request a reauthorization URL,
but the owner must sign in and explicitly approve the additional scope; the
current grant is never silently expanded.
Frevana, not Glyph, browses sources and schedules this work. Research jobs and
configuration remain owner-only; completed company business findings are shared
with signed-in users. New consent is required; token refresh never expands
old permissions. Research does not update company profiles, Salesforce, mailbox,
sending, enrollment or deletion permissions.

Store each selected ad's direct link, attributed library status/market/date,
up to three featured examples per platform and three creative-review candidates
overall. Do not claim proven performance rankings, include selection reasons,
or supply improvement recommendations. Platform and tech-stack checks require
evidence; unavailable sources remain unknown and “not detected” applies only to
inspected pages. A tracking pixel cannot establish active advertising.
See [the research contract](company-research.md).

## 8. Required review checklist

Maintainability is a safety concern: run `pnpm check:structure`, preserve the
existing complexity/depth limits and consolidate genuinely identical behavior
without hiding domain rules in generic frameworks. Do not classify generated
public exports, manifest/CLI entrypoints or active compatibility paths as dead
merely because a text search finds no direct app import. When a test-only facade
is obsolete, move its safety assertions to the shipped service/query boundary
before removing it; do not remove tests to make an audit green.
The structure gate must include both shipped frontend and API entrypoints, with
real-CLI orphan and unsupported-import negative controls for each. Before removing
a dependency, check CSS/plugin loading, peer requirements, package ownership,
code generation and build/runtime usage, not just static JavaScript imports.

Type-aware Promise checks apply to both the API and Glyph frontend. Await
operations whose completion matters; catch asynchronous UI failures and show
them to the user. Mark background query refetches explicitly only when errors
remain observable in query state. Retry controls must handle both thrown errors
and rejected Promises, and prevent duplicate retries while pending. Complexity
and nesting rules are errors, not advisory warnings; never raise their existing
limits or add lint/TypeScript suppressions just to obtain a clean audit.

Before merging or publishing a behavior change, verify:

- Does the implementation preserve Gmail-native sending and the
  same-origin, verified-mailbox rules? Do shared To/Cc/Bcc messages preserve roles,
  keep Bcc private, and report aggregate signals without claiming recipient identity?
- Are all reads and writes owner-scoped, including error paths and nested links or
  events? Are public token routes deliberately narrow?
- Are event meanings accurate, persisted once, and independent—especially that
  a click/reply cannot create an open?
- Are permissions, stored fields, logs, URLs, and test fixtures limited to what
  the feature requires, without PII/secrets leakage?
- Do rate limits, uncertain sends, partial reply scans, extension reloads, and
  browser-closed limitations fail safely and truthfully?
- Are schema/API/extension/generated-client contracts and the relevant tests
  updated? Does the required-source inventory include any newly critical module?
- Did documentation, quality, integration, HTTP, smoke, runtime and build checks
  applicable to the change pass? Is any real
  provider behavior still an explicit, honestly documented release-smoke item?

## 9. Canon change control

Update this document when product behavior, data meaning, ownership, privacy,
connector permissions, supported environments, or release policy changes. Update
code, API/schema/extension contracts, tests, and user-facing caveats in the same
change. Preserve historical audit results as dated snapshots; do not copy old test
counts or deployment findings forward as present-day guarantees.
