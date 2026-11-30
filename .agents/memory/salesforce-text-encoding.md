---
name: Salesforce mis-encoded text
description: Why enrollment can fail on Salesforce values containing C1 control characters, and how it must be surfaced.
---
The user's Salesforce Leads include CSV-imported values with mojibake (UTF-8 "—" stored as "â" + U+0080/U+0094). Those C1 control characters are rejected as not email-safe when a sequence merge field reads them; browsing a report does not read merge fields, so it looks fine until enrollment.

**Why:** a 200-lead report enrollment failed with a generic "could not be verified" error because the fixed code was unmapped and only the first bad record aborted.
**How to apply:** keep the safety check; report every affected record and field (labels only, never values) in one message, and never strip or auto-repair the characters silently.
