# Automatic email sequences

By default, the guided creation wizard browses the saved Salesforce Lead mirror, not live
Salesforce queries. Search and keyset paging consume no Salesforce API calls.
The picker labels the last complete sync, incomplete scans and any active quota
cooldown; it never silently substitutes saved rows for a live lookup. Saved
opt-outs and unknown eligibility cannot be selected. Copy preview and enrollment
still re-read Salesforce and enforce current identity, eligibility and permissions;
a saved selection is not authorization to enroll or send. Missing mirrors need
an administrator sync in Settings, not automatic unbounded live retries.

The audience step also offers **Salesforce Report** as an explicit alternative.
Search by report name, choose an accessible report, then select eligible Leads
from one scrollable recipient list before preparing shared copy or individualized CSV
drafts. This is a report-membership snapshot, not a live subscription. Changed
membership, organization, report or source invalidates the selection; incomplete
report results cannot be selected. Load up to 2,000 report recipients together;
if Salesforce reports truncation or another page, refine the report rather than
selecting a misleading subset. The group/individual selection limits remain
50/200. Report search and recipient loading use live
Salesforce reads, so provider permissions and quota cooldowns still apply.
There is no background polling or automatic retry. Contacts are visible but
disabled in this Lead-only creation workflow; use **Salesforce reports** on an
existing group sequence's detail page for the established Lead-and-Contact
enrollment flow. Neither report browsing nor selection enrolls or sends.

The sequence wizard pins the expected Salesforce organization to
`00Diw000005QdyvEAC`. Its returned 15- or 18-character organization ID must
match that exact, case-sensitive 15-character prefix. The pin is not an authorization fallback:
missing verification or a different organization blocks selection and continuation.
Backend connection and enrollment checks still verify the actual connected account.
The audience step lists unmet requirements beside **Continue to copy**, including
a missing sequence name, unverified/mismatched organization, no selected eligible
Leads, or an operation still running.

## User workflow

Individualized CSV imports default to emails on day 1, day 3 and day 7:
`Email1_DelayDays=0`, `Email2_DelayDays=2`, `Email3_DelayDays=4`.
These values are waits relative to the previous email, not absolute day numbers.
Missing or blank delay cells use those defaults; explicit CSV delays override
them. This default applies only to new CSV parsing and does not reschedule
existing drafts, approved sequences or enrollments.

User-facing individual-draft uploads accept CSV only, not JSON files. The
browser converts valid CSV into the existing structured API request internally.
Invalid Lead IDs, duplicate IDs, missing or unsafe copy, invalid delays and
flagged rows are rejected for ingestion, with CSV row/column errors rather than
an instruction to upload JSON. Failed uploads can enter the reviewed repair
flow below; they still cannot stage drafts until deterministic revalidation passes.

### Reviewed CSV repair

Both the sequence wizard and standalone individual-draft importer retain failed
uploads in browser memory and show their local row/column problems. Keep the page
open: this is a cancelable, request-driven review, not a persistent background job.
Reloading loses the in-memory review; download accepted corrections first.

Known legacy header names can be proposed for renaming. Missing/invalid Lead IDs
can be checked through `POST /api/glyph/salesforce/csv-repair`, using row numbers,
existing IDs and email addresses only. The endpoint requires a signed-in
administrator and same-origin request, pins Salesforce organization/user around
the reads, and uses the shared Salesforce quota/cooldown transport. It performs
at most four bounded query batches plus two identity reads for 200 rows; there is
no scheduled polling. A per-instance user guard permits four repair requests per
minute; the provider's durable quota guard remains authoritative across instances.

An ID is proposed only for one exact eligible Lead email match. Converted,
opted-out, ambiguous, missing and conflicting results cannot become automatic
repairs. An existing valid-looking ID is never replaced automatically. All queried
matches count toward ambiguity, including ineligible Leads. Incomplete provider
pages or connection changes fail closed.

Claude receives only trusted finding-status counts to explain the results,
through Replit AI Integrations for Anthropic. It does not receive outreach copy,
email addresses, Lead IDs or raw provider messages, and cannot select identities
or apply repairs. Missing configuration, timeout or failure is explicitly marked
unavailable; deterministic findings can still be reviewed. AI requests use Replit
credits. No external Frevana runtime is needed.

Each proposal shows its original value, proposed value and reason. Nothing is
selected initially. Select corrections and separately confirm review before
applying them. Approval is invalidated when the proposal revision or selected
corrections change. Only accepted header/ID cells change; copy, metadata and rows
are preserved. Unresolved fields require a downloaded CSV to be edited and
reuploaded. The download contains the current accepted CSV, never unapproved fixes.

Application reparses the corrected CSV using the strict ingestion validator.
Wizard staging still requires an exact match to the selected audience; it never
silently removes surplus rows. A repair is not draft approval, enrollment,
permission to send, or a Salesforce write. The existing pending-draft review
and sending safeguards remain separate.

### Group individual sequences for tracking

On **Sequences**, choose **Group sequences**, name the group, and select
2–1000 of your approved individual sequences. Choices show company, contact and
email, rather than relying on the identical default sequence names. The directory
shows one named group row in place of its members. Open it for combined,
per-step and per-lead reporting, or to rename the group and change its members.
The member sequences remain accessible from the group's detail page.

Groups are personal reporting views, stored in PostgreSQL and refreshed every
30 seconds; underlying sequences remain shared with signed-in users as before.
Only their owner can read a group or its private aggregate signals. Each
sequence can be in one current group. Membership removal retains the previous
association rather than deleting it. Concurrent edits require the saved revision;
a conflict preserves the form and requires an explicit reload/review.

Manual group reads and edits never approve drafts, move enrollments, change
personalized copy or send times, bypass limits or alter stop-on-reply. Status
counts describe the original enrollments, and sent-message signals come from
their existing messages and events. Pixel loads remain image requests—not
verified human opens. Clicks/replies never create an inferred open. Known
automated clicks/replies and unsent messages are excluded from aggregate
engagement. No provider calls or emails are triggered by report reads or manual
group edits.

Owners have confirmed **Start group** and **Stop group** actions on named
reporting groups, and **Start cohort** and **Stop cohort** actions on automatic
cohort reports. These actions affect only current group membership or current
approved cohort membership; they do not add recipients, change membership,
approve drafts, or alter saved copy or schedules. Starting activates eligible
non-archived member sequences and resumes paused enrollments. Enrollments marked
`needs_attention`, replied, completed or cancelled are not resumed. Stopping
pauses eligible sequences and active enrollments while leaving processing sends
untouched. Due emails may send automatically after Start under existing pacing.
A Gmail submission already in progress may still complete after Stop. Saved
reporting-group controls require the revision the owner reviewed; both controls
serialize with worker claims and preserve each enrollment's next step, reply
suppression and no-retry behavior.

### Create and manage a sending sequence

Sequences and their template copy/enrollment state are viewable across signed-in
Glyph users under the [shared-record contract](shared-records.md). Only the owner
can edit, enroll recipients, pause/activate/archive or send. Private sent-message
links, provider diagnostics and recipient-specific resolved copy snapshots are
not shared.

Open **Sequences → New sequence**, name it, and choose **Group sequence**
(shared copy with optional A/B testing) or **Individualized cohort** (one CSV
row of tailored copy per Lead). Select Salesforce Leads before preparing copy;
selection alone never enrolls anyone. The group limit is 50; the individual
draft limit is 200. Paging retains selection; a new search or mode change clears it.

For a group sequence, enter subjects, formatted bodies and whole-hour delays,
then **Save paused and review copy**. Saving sends nothing. Preview personalized
saved copy for a selected Lead, confirm permission, then explicitly activate and
enroll. Enrollment rechecks all selected Leads and their required fields.
For an individualized cohort, upload a CSV matching the selected Lead IDs exactly.
Submission stages named private drafts for reviewer approval; it does not enroll
or send. See [individual sequences](individual-sequences.md).

Existing sequences still support **Add contacts or leads** on their detail page,
or select recipients on **Contacts** or **Leads**, choose the active sequence
and explicitly enroll them. Leads share the same owner-scoped contact identity.
Enrollment authorizes automatic delivery.

Steps reuse the web composer's rich-text body editor: fonts, emphasis, lists,
alignment and labeled links. Saving keeps both sanitized HTML and a plain-text
alternative; older plain-text steps remain supported. Moving or removing steps
must preserve each remaining editor's identity and unsaved content. Enrollment
snapshots include formatting, which is retained in the outgoing MIME and tracked
links. This is an authoring editor, not the immediate-send composer: recipients
and timing come from enrollment; attachments and calendar insertion are not
offered in sequence steps.

The first step accepts zero hours and is queued at least one minute after
enrollment. Later delays must be at least one hour and run from the preceding
**confirmed** send, not from enrollment or a missed schedule. A delayed server
does not send several overdue steps at once. Each step has its own message
identity and tracking. Follow-ups retain the subject of that recipient's first
confirmed sequence email and reply to it using verified Gmail metadata and
standard `In-Reply-To` / `References` headers. Recipients never share a sequence
thread; subjects alone never establish reply relationships.

Body copy and delays are snapshotted per enrollment. Editing a sequence changes new
enrollments only. Pause a sequence to hold its queue; pause, resume or cancel an
individual enrollment on its detail page. Archive is permanent and cancels
pending enrollments without deleting their histories. An already-processing
email may still be submitted; submitted messages cannot be recalled.

History links to the actual stored emails and reports message states, not
assumed delivery. Gmail accepting a send is not proof of recipient delivery.

### Threaded follow-ups

Future follow-ups, including pending steps in older enrollments, reply to the
enrollment's first confirmed email and retain its actual sent subject. Legacy
per-step subjects are not used for these future sends. Already-delivered emails
are not rewritten, resent or retroactively regrouped in recipient inboxes.
Missing or inconsistent enrollment history, unavailable Gmail thread metadata,
or a changed original message reference blocks sending rather than falling back
to a new thread. Uncertain sends still require review and are never retried
automatically. Subject A/B testing applies to the first step; follow-up copy
experiments compare bodies while retaining each recipient's original subject.

## Copy experiments and analytics

Owners can view sequence-wide and per-step analytics even without an experiment.
Totals count confirmed messages across all enrollment snapshots, including older
versions; per-step rows aggregate by step position. Assigned counts enrollments,
not messages. An enrollment can contribute one message to each step.

An owner can test A/B copy across the entire sequence. Variant A is the current copy;
variant B has its own formatted body and, on the first step, its own subject.
Follow-up variants share the recipient's original subject. Both variants share
the step's delay. At enrollment, each recipient receives one A/B assignment and
keeps it and its rendered Salesforce fields throughout every step in an immutable
snapshot. The less-populated variant is assigned next, with a cryptographic
random choice only when counts are equal. Counts include actual enrollments in
the same sequence experiment version, including paused, cancelled and completed
ones. The sequence row lock serializes assignments across batches and server
instances; duplicate/skipped recipients and failed transactions do not consume
a position. Starting from balanced counts, populations differ by at most one.
Historical imbalances are corrected through new enrollments, never reassignment.

Enabling A/B creates editable B copy on every step, initially copied from A.
Legacy templates with B on only one step default other B copies to their A copy
when saved; already-enrolled step-only experiments remain unchanged.
Editing any step's copy or delay, adding/removing/reordering steps, or changing
the test's structure starts one new experiment version shared by all steps for
new enrollments. An unchanged save keeps its version. Existing assignments
and copy never change.

The owner-only results show assigned recipients, Gmail-confirmed sends, reply
signals, messages with tracked clicks, and pixel-load counts by variant. Rates
use confirmed sends as the denominator. Clicks and replies are message-level
signals; pixel loads are approximate and may include privacy proxies or
scanners. Results are descriptive, not statistical proof, and Glyph never picks
or rolls out a winner automatically. Salesforce copy preview shows both variants
without assigning a recipient or scheduling an email.
Only the assigned variant must resolve at enrollment; the read-only preview
resolves both variants so the owner can review each before use.

## Enrolling from Salesforce reports

Sequence owners with system-admin access to the shared Salesforce connection can
open **Add people from a Salesforce report**, search accessible reports, and
review Lead and Contact detail rows before explicitly enrolling up to 2,000
people from a complete report. The report-wide **Select all** control reads
pages in bounded batches. Choosing or running a report never enrolls anyone by itself.
Preview supports browsing but not automatic enrollment.

Use a tabular, summary or matrix report with detail rows and explicit **Lead ID**
or **Contact ID** columns. Joined reports and email-only/summary-only rows are
rejected; Glyph never treats an arbitrary email cell or lookup ID as authority
to send. Contacts use their Account name for Company personalization, and
readable source-record fields supply the existing recipient field tokens.

Salesforce may return only part of a report. Glyph displays a partial-results
warning and only pages the returned recipients; refine the report in Salesforce
to reach omitted rows. The action enrolls selected people, not the entire report.

Before enrollment Glyph reruns the report, checks its membership fingerprint and
the selected IDs, pins the connected organization/principal across reads,
rechecks opt-outs/conversion/email eligibility, and obtains the sequence's
required personalization fields. Permission confirmation and sequence ownership
are mandatory. Imports and enrollment commit together, preserving existing Glyph
contact identities and freezing source-specific copy and balanced A/B assignment.
Duplicate emails with conflicting copy block the batch. Report execution and
record reads are GET-only; this flow never changes Salesforce records or report
filters and does not create ongoing report-triggered enrollment.

## Scheduling and safety contract

- Only enroll people you have permission to contact. This feature does not prove
  marketing-law compliance or discover consent on your behalf.
- The sender is the account's verified, owner-bound Gmail connection captured
  at enrollment. Reconnecting a different sender pauses work rather than
  silently changing the sending mailbox.
- Authoring and emergency pause/cancel require an authenticated session and
  same-origin mutation, but remain available without a working Gmail connection.
  Enrollment additionally verifies the owner's sending mailbox.
- Preview may author sequences, but cannot enroll real recipients. The automatic
  worker starts only in production mode; it never automatically sends from the
  development workspace. Tracking/message origins stay with the owning database.
- A fresh recipient-specific Gmail header search checks standard message
  references against **all** prior steps. It has no dashboard 30-day cutoff.
  A genuine matched reply, including a reply to an earlier step, stops later
  steps. Automated responses and unrelated subjects do not count as replies.
- Partial reads, pagination beyond the bounded search, throttling and provider
  errors never establish absence of a reply. Incomplete searches postpone work;
  failures before creating an attempt pause for review. Unexpected exceptions
  record a fixed dispatch phase without storing raw provider, SQL, or message
  error text, so reviewers can identify the failing check safely.
- Claims are durable and atomic across instances. There is at most one processing
  enrollment per owner. Each enrollment/step has a unique attempt, persisted
  before Gmail submission. Composer and worker share the same one-shot submission
  service and existing draft claim/Sent confirmation transactions.
- No automatic send retries. A provider rejection, interrupted response or
  abandoned processing claim is held for review. After 15 minutes an abandoned
  claim becomes `needs_attention`, not sendable. Such enrollments can be cancelled
  but cannot be blindly resumed. Inspect Gmail Sent before manually taking action.
- Requests to Gmail and MIME preparation do not hold a database transaction open.
- Automatic pacing is at most one email per minute and 1,500 attempts per rolling
  24 hours per owner. There is no per-account sequence-count cap. The other
  limits are 2,000 recipients per report enrollment request (other enrollment
  pickers retain their 50-contact batch limit) and 2,000 lifetime enrollments
  per sequence. Duplicate contacts in the same sequence are skipped, not restarted.
- Copy supports 1–12 steps. Salesforce Leads can use the **Insert field** control
  for readable standard or custom Salesforce fields, with explicit configurable
  fallbacks for blank values. Values resolve per Lead at preview/enrollment and
  are frozen in the owner-bound enrollment snapshot. Missing or unreadable fields
  fail closed; review the rendered copy and recipients before enrollment. See the
  [Salesforce personalization contract](salesforce-activity.md). Resolved
  recipient copy is not included in shared sequence details. Newly created
  sequence messages enable pixel and click tracking. Each step
  has separate tokens and its own stored activity history, accessible through
  its message link in enrollment history and through Emails/Activity.
  Pixel loads and link requests are approximate, may be automated, and are
  not proof of human reading. Only URLs present in the copy can generate click
  signals. Already-created messages are unchanged; no historical activity is
  fabricated or backfilled. Matched replies remain visible.
- There is an unavoidable gap between checking Gmail and submitting a send:
  a reply arriving during that gap can race with submission.
- A/B assignments are balanced transactionally at enrollment (random ties), once
  for the entire sequence, and frozen with
  the selected copy; retries never reassign or resend. Only owners can read
  experiment aggregates. Historical copy versions remain separate so edited
  experiments are not combined. Do not expose resolved copy, recipient identity
  or message links in analytics responses.
- Thread metadata is stored atomically with each follow-up's draft and attempt.
  Before submission the original's Gmail message ID, thread ID and RFC Message-ID
  are checked through the owner's transport. No metadata lookup or provider send
  holds a database transaction open. Pixel tokens and link tokens remain distinct
  per message even within a shared conversation.

## Enrollment selection and blockers

The sequence detail page explains paused, archived and shared-view restrictions
instead of silently omitting enrollment. **Activate** is an explicit owner action:
it also resumes sending for existing active enrollments. Preview permits browsing
and copy review, but all enrollment controls require the published environment.
Preview records and selections do not transfer.

Salesforce lead search includes **Select all eligible leads on this page** and
**Clear selection**. Selection persists across search-result pages, up to 50
leads per batch; a new search clears it. Salesforce report enrollment has page
and report-wide select-all controls, up to 2,000 eligible recipients for one
atomic enrollment. Report pages remain 200 rows; report-wide selection checks
the same complete report fingerprint on every page. Bulk selection excludes
ineligible rows and never grants permission or submits enrollment; explicit
permission confirmation is still required afterward.

An HTTP 409 is a rejected enrollment, not necessarily a paused sequence or
Preview restriction. Required personalization values, mailbox verification,
changed Salesforce membership, capacity and duplicate-address ambiguity can
also block it. Read the error beside enrollment and review saved-copy previews;
correct missing fields or configure an explicit copy fallback instead of
silently skipping recipients or sending unresolved placeholders.
Enrollment rejection logs retain fixed categories only, never recipient
identities, email copy, raw provider responses or exception messages.

## Hosting requirement

The worker polls once per minute while the API is running and checks persisted
due work on startup. Process restarts do not lose the schedule. In-process
timers do **not** wake a stopped server.
Production logs include sanitized worker startup, five-minute progress
heartbeats, due-queue no-progress warnings and long-running-batch warnings.

The existing hosting was verified as Autoscale during implementation.
[Replit's deployment guidance](https://docs.replit.com/cloud-services/deployments/autoscale-deployments)
distinguishes Autoscale scaling to zero from an always-on Reserved VM or separate
scheduled job. Reliable unattended timing requires one of those supported
arrangements. Do not silently change hosting costs, add a personal Agent routine,
or present an active browser tab as a reliable scheduler. Until an always-on or
independent wakeup arrangement is approved and configured, exact unattended
timing remains an operational blocker.

## Schema and release

Schema review `0021` is additive. Sequence/attempt owner relationships have
composite foreign keys and unique step claims. Contact IDs are accepted only
after owner-scoped contact lookup. The read-access schema declaration preserves
an existing production table; it adds no token issuance or public file endpoint.
No production records or token values are copied into development.

The ordinary development push encountered an unrelated existing attachment-key
prompt. It was not forced and truncation was not selected. Only explicitly
reviewed additive statements were used in development.

The actual Publish diff must be inspected, not just its summary flags: a current
diff reported no structural loss while containing DROP statements. The new
contact-email foreign key exposes an existing unique-index introspection issue;
it must be safely deferred or separately staged with prerequisites under the
database change-approval rules before publishing. Never approve a diff that
removes the contact uniqueness index or the preserved read-access table.

The user selected **staged support keys first** and **keep current hosting**.
The [staged review package](approvals/sequence-support-keys/README.md) proposes a
separate owner/contact-ID UNIQUE, followed in a later Publish by the contact-ID
FK. It preserves email uniqueness and the originally authorized email snapshot.
It is a draft only: the current schema still has the email-based FK, and no
protected change is authorized. Hosting remains unchanged, with the unattended
timing limitation above.

## Verification

`scripts/tests/sequences.integration.test.mjs` runs against isolated schemas and
mocked Gmail writes. It exercises API auth/origin and owner isolation, snapshots,
duplicate enrollment, pending timing, simultaneous claims, pause/cancel,
provider uncertainty/rejection, restart recovery, partial scans, real reference
matching through mocked Gmail transport, older-step replies, frozen A/B
assignment, owner-only variant metrics and database checks.

`artifacts/glyph/tests/sequences.test.tsx` covers the live API hook contracts,
contact IDs, active sequence choices, variant copy editing,
field insertion, controls and history.
`artifacts/glyph/tests/sequence-creation-wizard.test.tsx` covers the guided setup,
cross-page selection, paused-save/preview/consent boundary and CSV draft staging.
Both suites are required by discovery gates and the existing test-size budgets.
The CSV repair unit/UI suites cover preserved copy and metadata, approval gates,
ambiguous/unresolved results, audience mismatches, quota failures and stale upload
responses. `scripts/tests/csv-repair.integration.test.mjs` mounts the production
application against an isolated database with mocked Salesforce/Clerk boundaries;
it verifies authentication, origin, role, organization, read-only provider calls,
ambiguity, opt-outs, incomplete reads and quota behavior. The explanation suite
verifies only status counts reach the mocked AI boundary and provider failures
remain explicit. These tests do not prove a live Salesforce grant, paid Claude
response, published deployment, or signed-in browser journey.
Live acceptance uses the user-designated mailbox pair from local handoff notes;
never hardcode it into application behavior or substitute a sender.
