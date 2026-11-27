---
name: Salesforce activity matching
description: User's Salesforce opportunity fan-out choice and native connection scope.
---

Use Replit's native Salesforce connection for logging Glyph activity. When a
matched Salesforce Contact has multiple linked Opportunities, log activity to
**all linked opportunities**.

**Why:** The user explicitly selected "Log to all linked opportunities" rather
than choosing one or logging only to the Contact.

**How to apply:** Preserve all-opportunity fan-out, deduplicate relationships to
the same opportunity, and never silently pick only the newest or primary one.
The shared connection does not authorize exporting other owners' private email data.
