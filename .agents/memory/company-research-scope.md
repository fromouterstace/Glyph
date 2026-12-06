---
name: Company research output scope
description: User requirements for Frevana-powered company ad and technology research.
---

Company research should record each ad's own link. Do not include explanations
of why an ad was selected as featured or needing improvement, or specific
recommended ad improvements. Include checkbox indicators for whether the
company uses Shopify, Wix, and other website platforms, plus its technology
stack.

**Why:** The user explicitly replaced ad-selection explanations and improvement
recommendations with website-platform and technology-stack identification.

**How to apply:** Preserve these output requirements when implementing or
revising the Frevana/Glyph research integration. This does not remove the
previously requested ad groups or authorize sending messages, deleting records,
or broadening unrelated MCP permissions.

New-company automation should not silently become an existing-directory
research backfill. Initial setup baselines existing companies; researching them
requires an explicit request.

**Why:** The requested trigger is adding a new company. Bulk research of existing
records would expand that scope and could cause unapproved external research work.

**How to apply:** Preserve opt-in and baseline behavior when changing discovery
or adding a Frevana scheduler. Offer explicit backfill separately if requested.

The workflow must trigger automatically with each newly created company, without
requiring a manual Research action or Frevana discovery call.

**Why:** The user explicitly clarified that each new company creation must
trigger this workflow.

**How to apply:** Cover every source that makes a company appear, including
imports and Salesforce sync. Keep the external Frevana research worker distinct
from Glyph's automatic job creation.
