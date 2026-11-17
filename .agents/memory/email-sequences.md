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

Engineering decision: enrollment authorizes a specific copy/timing snapshot,
not an indefinitely mutable template.

**Why:** Editing a template must not silently change outbound messages already
authorized for selected recipients.

**How to apply:** Template edits affect future enrollments. If adding support for
changing existing enrollments, require a separate explicit action rather than
silently inheriting edits during polling or dispatch.

For this Sequences rollout, the user chose “Stage support keys first” and
“Keep current hosting.”

**Why:** These were the user's explicit release-preparation choices.

**How to apply:** Prepare the staged key/FK repair under the existing protected
change approvals. Do not switch hosting; keep the unattended timing limitation
visible while Autoscale can sleep.
