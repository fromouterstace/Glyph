---
name: Salesforce activity matching
description: User's Salesforce opportunity fan-out choice, native connection and Lead search scope.
---

The user's Salesforce My Domain is `connect-flow-3312.my.salesforce.com`, and
the configured 15-character organization ID is `00Diw000005Qdyv`; prefer the My Domain to
infrastructure-dependent instance hosts.

**Why:** The user moved Salesforce to a new company and confirmed the connected
My Domain and organization as the target for Glyph.

**How to apply:** Verify the managed connection's destination and identity match
these values; do not confuse the connector proxy address with the Salesforce API
origin or treat a domain change as a change to organization identity.

The managed connector can return HTTP 403 when Salesforce returns a redirect;
this is not necessarily a Salesforce permission or quota rejection.

**Why:** A read-only identity request returned the proxy's explicit explanation
that provider redirects are not followed and the original request may have acted.

**How to apply:** Inspect the safe error explanation before diagnosing a 403.
Check the connection's My Domain destination rather than following redirects
with credentials or retrying writes. Reconnection requires user approval and a
successful read-only identity check afterward; healthy connector status is not
proof of working routing.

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
company and preserve existing Glyph records. Keep Salesforce read-only except
for the explicitly approved email-to-Contacted status automation and
meeting-booked Lead conversion below. This sharing approval concerns imported
Salesforce opportunities, not a blanket change to owner-authored Glyph
opportunities or private correspondence.

When a public Calendar booking is confirmed, the user approved Salesforce's
standard conversion for one exact-email unconverted Lead. This creates or links
the Account and Contact and creates an Opportunity.

**Why:** The user approved this durable CRM side effect after being informed of
the standard conversion behavior.

**How to apply:** Require a single exact-email Lead match and an authorized
administrator-owned booking; avoid ambiguous matches. Pin connector identity,
retain guest identity only in encrypted queued work, reconcile uncertain results
from Salesforce's converted Lead state, suppress Salesforce notification email,
and erase encrypted identity at terminal outcomes. Never broaden this exception
to opens, clicks, or unconfirmed meetings.

A Salesforce Lead with logged email activity should advance to Contacted in
both Salesforce and Glyph.

**Why:** The user requested this rule and selected “Update Salesforce and Glyph”
after being told that Salesforce writes may trigger existing CRM automations.

**How to apply:** Use actual logged email activity, not open/click signals or
planned emails. Preserve converted and later-stage Leads rather than downgrading
them; this approval does not authorize other Salesforce field changes.

Do not assume Salesforce Task has a `Type` field; some connected orgs expose
`TaskSubtype` without it.

**Why:** The real connection rejected a static `Type = 'Email'` filter even
though email subtype and Enhanced Email activity reads were supported.

**How to apply:** Build email-activity criteria from the actual readable Task
metadata, not from a generic Task field list.

Salesforce reports can supply sequence enrollment recipients from both Leads
and Contacts.

**Why:** The user requested report-based enrollment and explicitly selected
“Leads and Contacts.”

**How to apply:** Keep the selection tied to real report members and readable
source records, preserving opt-outs, ownership, personalized copy and existing
contact identities. Report selection alone must not authorize automatic sends.

Keep default sequence audience browsing mirror-backed and explicitly label saved
data. Live report browsing must be a separate, user-selected source with a
quota disclosure, not a silent fallback to live directory scans.

**Why:** The shared Salesforce organization has a 15,000-call daily budget.
Audience searches and pagination must remain usable during provider cooldowns
without spending more quota or treating cached opt-out information as current.

**How to apply:** Preserve fresh identity, eligibility and field checks before
enrollment. A quota retry deadline is only the next allowed attempt, not proof
that Salesforce's rolling usage has recovered. Never claim the Lead mirror
contains report membership or Contacts; those need the explicit report workflow.

Pin sequence creation to the user's expected Salesforce organization, but do
not treat that pin as evidence that the connected account has been verified.

**Why:** The user asked to hardcode their organization while addressing blocked
sequence creation. A known organization identifier must not become a substitute
for current connection identity and permission checks.

**How to apply:** Accept equivalent Salesforce 15-/18-character identifiers;
fail closed on a different or unverified organization and explain the blocker.

Treat Salesforce field metadata as principal-specific, not organization-wide.
Metadata caching is a latency optimization, never an approval or sending grant.

**Why:** Users in the same Salesforce organization can have different field
permissions. An organization-only metadata cache could reuse another connected
principal's field visibility; cached Lead eligibility could miss a new opt-out.

**How to apply:** Scope reusable metadata to the verified organization and
Salesforce user. Preserve current identity, live Lead eligibility and mailbox
checks; provider field-access failures must stop approval rather than use
previously fetched values.
