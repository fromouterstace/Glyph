---
name: Automatic email sequences
description: User-confirmed scope for the Sequences workflow and its automatic sending behavior.
---

Add a navigation item called Sequences, with contact selection from Contacts,
prepared copy for multiple scheduled email steps, and subsequent emails sent
only while preceding sequence emails remain unreplied to. The user explicitly
chose automatic sending rather than approval before each send.

**Why:** The user requested this workflow and confirmed “Send automatically.”

**How to apply:** Treat Sequences as explicitly authorized app-managed email
automation, while retaining the existing Gmail-native compose workflow. This
does not authorize automatic retries of an uncertain send or cross-owner use of
a mailbox.

The owner-wide automatic sequence-send cap is 1,500 attempts per rolling 24 hours.

**Why:** The user explicitly requested raising the daily send cap to 1,500.

**How to apply:** Keep the rolling 24-hour owner scope and one-email-per-minute
pacing. Do not change lifetime enrollment limits, mailbox permissions, or
uncertain-send handling when changing this cap.

Engineering decision: enrollment authorizes a specific copy/timing snapshot,
not an indefinitely mutable template.

**Why:** Editing a template must not silently change outbound messages already
authorized for selected recipients.

**How to apply:** Template edits affect future enrollments. If adding support for
changing existing enrollments, require a separate explicit action rather than
silently inheriting edits during polling or dispatch.

New sequence emails must report their own pixel-load, tracked-link and matched
reply activity, rather than silently disabling tracking for automation.

**Why:** The user expects each email in a sequence to report opens, clicks and
other activity.

**How to apply:** Keep distinct message identities and tokens per step. Preserve
approximate-signal caveats and never fabricate tracking history for older mail.

Sequence authoring should use the web composer's formatting editor rather than
an unrelated plain-text-only field.

**Why:** The user explicitly asked why the web composer was unavailable when
creating an email sequence.

**How to apply:** Reuse the shared editing tools and preserve formatting through
the enrollment snapshot and outgoing email, following the rich-composer storage
rules. Saving sequence copy must remain separate from sending.

For this Sequences rollout, the user chose “Stage support keys first” and
“Keep current hosting.”

**Why:** These were the user's explicit release-preparation choices.

**How to apply:** Prepare the staged key/FK repair under the existing protected
change approvals. Do not switch hosting; keep the unattended timing limitation
visible while Autoscale can sleep.

Sequence personalization must use the selected Salesforce Lead's fields, not
silently substitute preserved Glyph Contact details for the same address.

**Why:** The user wants each email personalized from Salesforce, explicitly
including `{{COMPANY}}` and `{{First name}}`. Existing-contact preservation must
not make the personalized copy refer to a different name or company.

**How to apply:** Keep contact identity preservation separate from outbound-copy
values. Freeze recipient-specific copy when authorized, and reject missing
required fields rather than guessing a company from an email domain.

Salesforce personalization must support any field included in Salesforce, not
a fixed five-field list. Both web compose and sequence editing must have an
**Insert field** button.

**Why:** The user explicitly corrected the limited field support and requested
field insertion in both editors.

**How to apply:** Discover standard and custom fields available to the connected
Salesforce account, honor Salesforce access permissions, and use a consistent
field picker across the two editors.

For web compose with multiple recipients, use one chosen Salesforce record for
the single email, keeping To/Cc/Bcc intact rather than splitting into messages.

**Why:** The user explicitly chose “Use one chosen record” for group emails.

**How to apply:** All recipients see the chosen record's inserted values.
Keep record selection separate from recipient selection. Inserted web-compose
values become ordinary editable draft text so draft reloads retain the reviewed
copy without needing a live Salesforce lookup at send time.

Missing-field fallbacks are configurable, not an automatic rewrite of every
greeting. The user's example is First name falling back to Company + " Team".

**Why:** The user explicitly chose “Configurable field fallbacks” rather than
an automatic greeting rule.

**How to apply:** Offer alternate text or another readable Salesforce field with
an optional suffix in Insert field, for sequence copy and chosen-record web
compose. Treat null/empty/whitespace as missing, but retain zero and false.
Never insert a suffix by itself. Without a usable configured fallback, keep the
explicit missing-value block. Freeze resolved sequence copy at enrollment;
the dispatch unresolved-token guard must also reject tokens that have defaults.

Show the Preview enrollment restriction at the enrollment action before a user
submits, not only as a returned error below the picker.

**Why:** Enrollment authorizes real automatic emails. Repeated user attempts in
Preview showed that an enabled-looking button plus a distant error reads as a
silent failure. Preview data and selections are separate from published data.

**How to apply:** Keep Salesforce browsing and copy previews usable, visibly
disable real enrollment in Preview, and link to published Sequences without
assuming a development sequence ID exists there.

Sequence A/B tests assign each newly enrolled person one variant across all steps.
Every step should have editable A and B copy. Balance new assignments rather than
independently flipping a coin for each enrollee.

**Why:** After seeing two enrollees both receive A, the user expanded the initial
single-step scope: “each step should have a variant with step one assignments
of a or b getting the a or b variant throughout the entire sequence.”

**How to apply:** Freeze one sequence-wide assignment and resolved copy at
enrollment. Preserve earlier enrollments rather than silently changing their
authorized emails. Keep experimental versions separate when sequence copy changes.

Sequence follow-ups must thread per enrolled recipient and retain the first
email's subject, while each email keeps separate engagement tracking.

**Why:** The user explicitly chose “Thread follow-ups per recipient” after
reporting that messages from the same sequence appeared as separate Gmail
threads, and accepted retaining the original subject for reliable threading.

**How to apply:** Apply to future sends, including pending steps in existing
enrollments. Do not resend or claim to regroup previously delivered messages.
Keep unrelated recipients and enrollments in separate conversations.

Salesforce report enrollment must allow selecting up to 2,000 eligible recipients
across a complete report, with explicit permission confirmation.

**Why:** The user requested report-wide select-all enrollment for up to 2,000
recipients; page-only selection obscured the separate sequence capacity.

**How to apply:** Keep report pages and provider reads bounded, preserve the
report fingerprint and explicit Lead/Contact ID requirement across every page,
and enroll the reviewed selection atomically. Keep per-sequence lifetime and
sending-rate limits independent.

For Frevana's Claude workflow, each Salesforce Lead gets a separate sequence
draft pushed into Glyph through a draft-only MCP permission. Claude performs
Apollo research; Glyph stages the attributed copy for Stacy to review, edit and
approve before it can enroll or send.

**Why:** The user explicitly requested per-lead Claude-to-Glyph drafts with a
named human review step before any sequence sends.

**How to apply:** Keep MCP staging separate from approval, enrollment and
sending. Default every step to 7:31 a.m. in the lead's resolved location
timezone, allow the reviewer to edit each step's date/time, send any calendar
day, and use 7:31 a.m. PST when the location cannot be mapped. Alert Stacy by
email and the existing Slack channel only after the submitted batch completes.

Researched outreach requested in Glyph must be saved as separate per-lead
pending sequence drafts; CSV/HTML deliverables alone do not complete that save.

**Why:** The user repeatedly clarified that the researched emails belong in
Glyph's individual-sequence review queue, with one three-email sequence per lead.

**How to apply:** Verify persistence through the actual review service, not
just generated files. For explicitly authorized Preview imports, the existing
backend intake services can be used with their normal verified-reviewer,
Salesforce-eligibility and owner-context checks; an external MCP connection is
not a prerequisite for this development-only operation. Never silently switch
between Preview and live data or bypass production write restrictions.

Use CSV only for user uploads of leads with their personalized outreach.

**Why:** The user explicitly corrected the JSON-only individual-sequence importer:
"The lead importer should be csv." They reiterated that it should be "csv only"
after a shared internal validator displayed a JSON-file error.

**How to apply:** Support the supplied leads-and-outreach CSV directly, preserving
multiline email copy and one sequence per lead. Reject JSON file uploads in the
UI; internal structured API payloads are not an upload format. Keep validation
messages CSV-specific and identify invalid rows/columns.

Default individualized CSV email timing to day 1, day 3 and day 7.

**Why:** The user explicitly corrected the default timing cadence.

**How to apply:** Use relative waits of 0, 2 and 4 days when CSV delays are
missing or blank. Preserve explicit overrides; do not reschedule existing
drafts or enrollments just because the import default changed.

Sequence creation should start with a name and a choice between a cohort of
individualized sequences and a regular group sequence with A/B testing, then
Lead selection followed by CSV outreach copy or shared copy respectively.

**Why:** The user requested this unified creation workflow. “Group sequence”
here means shared-copy sending, not the separate reporting-group feature.

**How to apply:** Keep audience selection distinct from actual enrollment.
Individualized copy still requires the designated reviewer's approval; choosing
a mode or uploading a CSV does not authorize outreach.

There is not a live Frevana app researching leads.

**Why:** The user explicitly corrected this assumption.

**How to apply:** Distinguish research performed in the conversation from
Glyph's draft storage. Do not describe a separate live Frevana research app as
existing or as a prerequisite for saving researched copy into Glyph.

Frevana offers crowdfunding campaign owners creative and paid-ad support, plus
post-campaign ecommerce support.

**Why:** The user confirmed this offer on December 2, 2026.

**How to apply:** Tailor sequence copy to public company evidence and these
services. Do not imply a company has buying intent, budget, or a need for help
unless public evidence directly supports that claim.

Every individual sequence email ends with:

🚀,
Stacy Bradford
Founding GTM at Frevana

**Why:** The user explicitly requested this exact signature for sequence emails
on December 2, 2026.

**How to apply:** Keep the signature as the final three lines of every updated
email body, without adding a sign-off after it.

Bulk approval should continue approving even if it cannot approve individual
sequences for any reason.

**Why:** The user explicitly requested this after an expired schedule in the
first draft blocked the rest of a bulk approval run.

**How to apply:** Keep per-draft approval and sending safeguards. Record each
failure and continue to the next draft without automatically retrying the failed
request. Preserve explicit user stop and navigation cancellation.

Owners may start or stop the current membership of a named individual-sequence
reporting group from that group's page.

**Why:** The user approved group-level send controls after seeing that the page
was reporting-only; they were told Start may send due emails.

**How to apply:** Require explicit confirmation and the reviewed saved-group
revision. Serialize the update with membership edits and worker claims; resume
paused enrollments only, never `needs_attention` or terminal enrollments. Stop
leaves already-processing sends untouched. Do not change membership, copy,
schedules, reply suppression, recipients or retry behavior.
