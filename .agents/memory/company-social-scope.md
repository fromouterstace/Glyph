---
name: Company social profile scope
description: The user's chosen boundary for company social feeds
---

Company social feeds should open on the platform's own profile in a new tab,
not as embedded feeds inside Glyph.

**Why:** The user explicitly chose “Open social profiles” when asked which
behavior to implement.

**How to apply:** Keep company links external. Do not add feed APIs, account
connections or embeds as part of ordinary company-page work unless the user
changes this requirement.

Company profiles created from synced Salesforce Leads must use Salesforce
fields only for website and social links.

**Why:** The user chose “Salesforce fields only” for this feature.

**How to apply:** Do not add external research or enrichment when filling
Salesforce-derived company links unless the user changes the source requirement.

Match Salesforce-derived companies using the Lead's business email suffix first.

**Why:** The user requested that Companies populate the company name using the
email suffix, with its website and Salesforce social links.

**How to apply:** Website-domain fallback must not split business-email contacts
away from their matching Salesforce company.
