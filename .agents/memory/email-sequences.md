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
