---
name: Salesforce activity matching
description: User's Salesforce opportunity fan-out choice, native connection and Lead search scope.
---

Use Replit's native Salesforce connection for logging Glyph activity. When a
matched Salesforce Contact has multiple linked Opportunities, log activity to
**all linked opportunities**.

**Why:** The user explicitly selected "Log to all linked opportunities" rather
than choosing one or logging only to the Contact.

**How to apply:** Preserve all-opportunity fan-out, deduplicate relationships to
the same opportunity, and never silently pick only the newest or primary one.
The shared connection does not authorize exporting other owners' private email data.

Do not treat a recipient enrollment batch limit as a Salesforce Lead search limit.

**Why:** The user explicitly expects to search all Salesforce Leads, not just the
first 50.

**How to apply:** Keep full-directory search separate from bounded result pages
and enrollment safety limits. Explain the distinction in recipient pickers.

Automatically sync all accessible Salesforce Leads and Opportunities into Glyph,
and share the imported Opportunities with all signed-in users.

**Why:** The user selected “Automatically sync all records” and then
“Share with all signed-in users” for synced Opportunities.

**How to apply:** Preserve distinct source IDs and multiple opportunities per
company, keep Salesforce read-only and preserve existing Glyph records. This
sharing approval concerns imported Salesforce opportunities, not a blanket change
to owner-authored Glyph opportunities or private correspondence.
