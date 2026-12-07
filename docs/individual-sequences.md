# Individual lead sequences

Glyph accepts separate, recipient-specific drafts from Claude. Apollo research
and copywriting happen in Claude, not in Glyph. This workflow does not change
the separate company-research automation.

## Authorize Claude

Connect to `https://glyph.rocks/api/mcp` using OAuth. Every new authorization
includes `glyph:read`, `glyph:activity:read`, `glyph:sequence:draft`, and
`glyph:sequence:enrollments:read`, with their permissions displayed for
approval. Existing grants must be reauthorized; refresh cannot add scopes. The
consenting Glyph account must be the designated verified reviewer and have
Salesforce integration access.

Draft tools never approve, enroll, select a sender, change Salesforce, or
delete records. Completing a batch requests transactional review notifications
only. No outreach goes to a Lead until explicit browser approval.

## Submit a complete batch

### Browser file import

**Sequences → New sequence → Individualized cohort** prompts for a cohort name,
then Salesforce Lead selection and CSV copy. The CSV must match the selected
Lead IDs exactly, comparing their first 15 characters, without missing, extra
or duplicate rows. Cohort names appear in the private review queue and detail,
not in shared generic individual-sequence copy. Uploading stages drafts only.

The designated reviewer can also use **Import individual drafts** on
`/sequences/individual`, without an MCP client. CSV is the primary file format:
one row per existing Salesforce Lead, with `SalesforceLeadId`, `Email1_Subject`,
`Email1_Body`, `Email2_Subject`, `Email2_Body`, `Email3_Breakup_Subject`, and
`Email3_Breakup_Body`. Quoted multiline bodies, commas, escaped quotes and a
UTF-8 BOM are supported. Import never creates Salesforce Leads.

Optional `Research_Summary`, `Buying_Signals`, `Frevana_Angle`,
`Research_Limitations` and newline-separated `Source_URLs` retain research.
HTTP-only source references stay in the summary; clickable sources require HTTPS.
Rows marked `needs_review` or with a `Do_Not_Send_Reason` block the file.
Optional `Email1_DelayDays` through `Email3_DelayDays` default to 0, 1, 1.
These are editable draft-date defaults, not sending authorization.

Exported batches can include a common `BatchExternalId` and
`SalesforceOrganizationId` on every row, preserving the original JSON batch's
identity and exact `Research_Summary`. Without metadata, the browser reads the
current Salesforce organization through the authenticated metadata API and
derives a stable batch key from that organization and the sorted Lead IDs.
Reordering rows, renaming the file or editing copy does not generate a new key:
changed copy conflicts rather than silently overwriting a previously imported
draft. Keep batch metadata when editing an exported CSV.

Previously prepared JSON files remain supported, containing
`format: "glyph-individual-drafts-v1"`, a stable UUID `externalId`, the Salesforce
`organizationId`, and `drafts` (1–200 unique Leads). Each draft uses the
`leadId`, `researchSummary`, `researchSources`, and `steps` shape documented below.
Files are limited to 8 MB. The browser parses the file locally; only structured
draft records are submitted, not an uploaded file or public asset.

The page displays the destination host/environment and sequence/email counts.
Explicit confirmation saves pending drafts only. The authenticated,
same-origin POST `/api/glyph/individual-sequences/import` derives the reviewer
from the session and reuses the existing Salesforce validation, owner-scoped
intake and batch completion services. Schema review 0033 adds a nullable private
cohort name; older unnamed batches display a generic fallback.

Named, completed cohorts with approved children automatically appear on the
Sequences page as owner-private cohort reports. The report uses the saved cohort
name and the existing reporting totals, per-step signals and per-enrollment
progress. It is a projection of approved drafts and their existing sequences, so
existing named cohorts need no backfill, migration, reapproval or reenrollment.
Viewing or refreshing a report cannot change sending state, copy or schedules.
Archived intake records retain their approved children's history. Pending drafts
are excluded; later approvals appear on refresh. Individual and bulk approval
invalidate the directory's reporting cache, and reports refresh every 30 seconds.
Automatic cohort reports cannot be renamed or have their membership edited
through the manual reporting-group API. Manual reporting groups remain
independent views and may overlap a cohort's reporting.

The owner can explicitly choose **Start cohort** or **Stop cohort** on an
automatic cohort report, then confirm. Start activates non-archived member
sequences with existing active, paused or processing enrollments and resumes
their paused enrollments. It never approves drafts, adds recipients or resumes
`needs_attention`, replied, completed or cancelled enrollments. Stop pauses
eligible member sequences and active enrollments; it leaves processing sends
untouched. Starting may automatically send already-due email under the current
pacing. A send already being submitted to Gmail may still complete after Stop.
The action preserves each enrollment's copy, next step, saved schedule, reply
suppression and no-automatic-retry behavior.

Requests contain at most ten drafts and are bounded below the JSON body limit.
The batch is not atomic across requests: earlier saved chunks remain visible
if a later chunk fails or the user stops/leaves the page. No automatic retry
occurs. Reimport the same unchanged file to resume safely using its original
external key; changed copy conflicts rather than overwriting existing drafts.
Completion requires every manifested Lead and queues the existing reviewer
notifications, not prospect outreach. Import does not approve, enroll, or send
to Leads. Dates use the editable intake defaults described below; follow-up
subjects retain the first subject for reply threading.

Preview imports remain in Preview. To save live drafts, use the control while
signed into the published Glyph app; never copy or replace the live database.

### MCP submission

1. Call `start_individual_sequence_batch` with a stable `externalId` UUID,
   the connected `organizationId`, and 1–200 distinct Salesforce Lead IDs.
   Keep the same external key and manifest for retries.
2. Call `stage_individual_sequences` with the returned `batchId` and 1–10
   `drafts` per request. Each draft has `leadId`, optional `researchSummary`
   (4,000 characters), optional `researchSources` (at most ten HTTPS URLs),
   and 1–12 steps. A step has `subject`, `body`, and integer `delayDays`.
   Copy must be fully resolved; do not send unresolved merge placeholders.
3. For the first step, zero `delayDays` selects the next 7:31 a.m. slot.
   Positive values add that many calendar days. Later steps add their delay
   after the preceding step, with a minimum of one day.
4. Retry identical chunks with the same batch ID after an interrupted
   response. The content hash excludes computed send dates so a retry on a
   later day does not replace the original review schedule.
5. Call `complete_individual_sequence_batch` only when every manifested Lead
   has a draft. Missing Leads block completion; nothing is silently dropped.
   Repeating completion never creates additional review notifications.

Leads must be readable in the expected Salesforce organization, unconverted,
not opted out, and have usable names and email addresses. Chunk validation is
atomic: a failing Lead prevents that chunk from being stored. Different copy
for an already staged Lead requires a new batch, not a silent overwrite.

## Review and approve

Open **Sequences → Individual lead sequences** (`/sequences/individual`).
Only the designated verified reviewer can read, edit or approve the queue.
Draft records and research remain owner-private.

Every step's subject, body, local date and local time can be edited. Save before
approving. Every save advances the revision; a stale tab cannot approve a
different revision. All dates must be future calendar dates and every step
must follow the previous one. Permission to contact the Lead must be explicitly
confirmed. Preview supports review and editing, but never real enrollment.

The reviewer can also bulk-save a three-step schedule across all currently
pending drafts in that account and environment, across every queue page. This
changes only send dates and times, advances each affected revision, and never
approves or sends. All pending drafts must have exactly three steps; every local
date/time is validated against that Lead's time zone. Any incompatible draft or
invalid schedule rejects the whole operation without partial updates. Approved
and archived drafts are unchanged.

The reviewer can separately set only the step 2 date across every pending
three-step draft. Each Lead keeps that step's existing local send time, and
steps 1 and 3 are preserved. Every resulting schedule must remain future-dated
and in order for its Lead; otherwise the atomic save rejects without changes.
This action also advances affected revisions and never approves or sends.

The reviewer can append the fixed Frevana signature to every email in all
pending drafts, across every queue page. The action preserves existing copy,
adds the signature only once, and advances each changed draft's revision.
Approved and archived drafts remain unchanged; the operation never approves,
enrolls or sends. If any pending email cannot fit the signature within the
copy limit, the whole operation rolls back.

Approval rechecks Salesforce organization, email, opt-out, conversion and
resolved timezone, and resolves the authorized owner's sending mailbox before
opening the database transaction. After authorizing the reviewer and checking
the saved revision, it rejects invalid schedules before external preflights.
Independent Salesforce and mailbox reads run concurrently; both must succeed.
The schedule and revision are checked again under the enrollment lock, including
when they expire or change while provider reads are in flight. Reviewer and
draft/batch reads are not repeated within the same approval preflight.
It creates one independent enrollment using
the exact saved copy and schedule. Concurrent/retried approvals create at most
one enrollment. Recipients with unfinished enrollments are held for review.
Existing Glyph Contact identities are preserved.

### Bulk approve pending drafts

In the published app, choose **Review all pending for approval**. This loads all
pages before displaying the recipient/company, saved revision, and email-step
count for each pending draft. Save individual edits first: downloaded CSV edits
and unsaved editor changes are not included. Newly submitted drafts after the
snapshot are not silently added. Cancel and reload to update the snapshot.

Confirm that you reviewed the saved copy/schedules, have permission to contact
all listed leads, and authorize automatic sending, then choose **Approve drafts
and activate sending**. Each request uses the existing reviewer-only,
owner-scoped, same-origin approval route and its exact revision, Salesforce,
mailbox, future-schedule and duplicate-enrollment checks. Preview is disabled;
the server independently blocks Preview enrollment.

Approvals run one at a time with progress and no automatic retries. Each draft
is attempted once; an individual failure for any reason is recorded and does not
block later drafts. Stop or leaving the page stops subsequent requests; an
in-flight approval cannot be recalled. Results distinguish newly approved,
already approved, failed/unconfirmed and unattempted drafts, with the recipient
and reason for each issue. Failed attempts advance progress but are never counted
as successful approvals.
Successful approvals remain active and may send while the run continues.
Definitive client/validation rejections are shown without a lost-response warning.
For transport errors, timeouts and server errors, approval may have committed;
reload the queue before manually trying those drafts again.
This is not an all-or-nothing group transaction.
Existing sending pacing, reply suppression and uncertain-send holds are unchanged.

The shared parent sequence contains generic placeholder copy only; the real
personalized content stays in the private review record and enrollment.
Generic contact enrollment cannot add recipients to an individual parent.
Approved drafts remain read-only; use the enrollment's existing pause/cancel
controls to stop future sends. Follow-ups retain the first message's subject
for per-recipient Gmail threading and keep separate engagement tracking.

### Archive unapproved copy

The reviewer can choose **Archive all unapproved drafts** and confirm in the
individual review screen. This applies only to that account and the current
environment, across all pages of its queue. Draft copy and research are retained,
but archived drafts disappear from review and cannot be edited or approved.
Approved drafts, their enrollment snapshots, and already sent emails are unchanged.
Archiving also closes affected batches to MCP replay; submit a new external batch
key for future outreach. Pending, unclaimed review alerts are suppressed.
Alerts already submitted cannot be recalled. Repeating archive is safe.

## Timezones and delivery limits

Salesforce City, State and Country are matched against an offline location
dataset, with exact unambiguous matches only. Addresses are not sent to a
geocoding service. Common country names such as United States and United
Kingdom are normalized. Missing, unknown, contradictory or ambiguous
locations use **PST fixed UTC−08:00**, including during summer; the queue makes
this fallback visible.

All calendar days, including weekends, are allowed. Default send time is 7:31
a.m.; the reviewer may change it for every step. Daylight-saving gaps are
rejected. If a time repeats when clocks move back, the earlier occurrence is
chosen deterministically. Absolute approved times are retained in each
enrollment; legacy reusable sequences keep their relative delays.

The existing Autoscale hosting and sequence worker are retained. Autoscale can
sleep, and the worker wakes at most once a minute while running. Existing
one-message-per-minute and 300-per-rolling-24-hours sender limits still apply.
Requested times are not exact delivery guarantees. Late sends remain paced.
The worker rechecks current Salesforce eligibility before each individual
message and retains existing reply suppression, original-sender checks,
tracking, and uncertain-send holds. No automatic outreach retry is added.

## Review notifications

Only full batch completion queues one email to the designated reviewer and
one message to `#ops-sales`. Messages include the review link and batch ID,
not Lead details, research or copy. The queue shows channel delivery status
and failures.

Notification writes are claimed durably. A missing external response is held
as uncertain, never blindly resent. Interrupted Gmail notifications reconcile
by a stable RFC Message-ID; Slack uncertainty remains visible. Preflight
identity or connection failures show as failed. Workers do not send
notifications in Preview.

## Database and verification

Approval reuses only Salesforce Lead field-description metadata for up to
30 seconds, keyed by the verified Salesforce organization, user and object.
Concurrent metadata reads share one provider request; failures are not cached
and the cache retains at most 32 keys per process. Unpinned metadata callers
continue to read the provider directly. Optional City/State/Country selection
and its validation share the same description rather than fetching it twice.

Every approval still reads current Salesforce identity before and after the
live Lead query, checks current opt-out/conversion/email/location values, and
validates the sender mailbox. Provider queries enforce current field access;
failed reads and identity changes invalidate cached metadata. No Lead records,
mailbox decisions or approval permissions are cached. Fixed-name timing logs
record Salesforce/mailbox preflight stage, elapsed milliseconds and outcome,
without recipient identifiers, message copy, credentials or raw errors.

Schema review 0029 adds draft batches, private drafts, and notification rows.
No historical schema reviews or existing database objects are modified.
The readiness probe requires all new tables and columns. Production schema
changes use the normal Publish flow, not build/startup DDL.

Regression coverage includes bounded input, batch/chunk retries, completion,
reviewer/owner boundaries, cross-origin writes, exact approval revision,
concurrent approvals, Salesforce opt-outs, timezone fallback/DST, calendar
date preservation, atomic bulk schedule saves, approved-draft isolation,
notifications and uncertain delivery, and MCP scope isolation. Verification
uses isolated data and mocked providers; it never sends customer email.
