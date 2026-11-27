---
name: Shared business records
description: User-approved global signed-in read access and owner-only mutation boundaries.
---

Leads, Contacts, Companies, Library, and Sequences should be viewable across all
signed-in Glyph accounts, not just an owner's account. Library sharing includes
file contents and the ability to save/copy them. Editing, enrollment and sending
remain owner-only; private correspondence and credentials are not shared.

**Why:** The user explicitly selected cross-user sharing, then confirmed Library
file contents after the saving/copying consequence was explained.

**How to apply:** Preserve this deliberate exception to owner-private reads
when adding APIs, UI controls, tests or database isolation. Do not broaden it to
all email data or assume an organization-limited audience. See
`docs/shared-records.md` for the permission contract.
