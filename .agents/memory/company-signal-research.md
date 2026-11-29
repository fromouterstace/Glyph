---
name: Company signal research
description: Architecture choice and evidence rules for company readiness research in Glyph.
---

The user specified that Anthropic SDR should call on all available skills when
asked, while focusing on the most pertinent skills when drafting outreach.

**Why:** The user asked; a single library selection must not confine a request.

**How to apply:** Treat the chosen starting skill as a hint, route across the full
library, and prioritize relevant guidance rather than applying unrelated workflows.

Use Claude inside Glyph to classify and summarize source evidence. Live research inputs must come from separately approved sources; a language model is not a source of current company facts.

**Why:** The user selected Claude inside Glyph over the Frevana queue path. Frevana's supplied readiness note says there is no documented public Agent-run endpoint, while company signals need auditable, current evidence.

**How to apply:** Keep acquisition and analysis separate; persist evidence links, observation times, and confidence. Treat CAC or campaign-performance changes as unknown unless authorized ad data supports them. Do not send confidential sales case studies to the model without explicit approval.

The user requested replacing Firecrawl with Anthropic-backed research and adding
Anthropic SDR. They selected the entire sales, marketing and small-business
plugin skill library, not just SDR-related skills. New companies should be
researched automatically and receive a personalized three-email draft; a human
must approve before emails can be sent.

**Why:** The user explicitly selected the entire library when asked to choose the
integration scope.

**How to apply:** Preserve this full scope when planning and implementing the
integration. Automatic research and drafting are not authorization to send.
These are requested product requirements, not a claim that the replacement or
SDR functionality has already been implemented.

Use Claude and Apollo for the planned research replacement: Apollo for authorized
company enrichment and Claude for evidence analysis and drafting.

**Why:** The user explicitly requested Claude and Apollo for researching.

**How to apply:** Verify Apollo authorization and actual read access before
claiming it is connected. Attribute enrichment to Apollo; it is not equivalent
to an independently fetched-page quotation. Preserve the distinction between
Anthropic SDK/API access and any separately configured MCP connection.

Search snippets are discovery aids, not page verification. Require fetched-page
quotation support before calling new evidence page-verified; this still does not
certify every claim. Treat unconfirmed hiring as uncertain and keep marketplace
creators' activity separate from the platform company's own activity.

**Why:** Live research missed an accessible official homepage, while a real
third-party job listing could not establish whether its opening was still current.

**How to apply:** Include bounded official-site fallback, retain uncertainty for
legacy and third-party evidence, and never infer internal adoption or buying
intent from a company's own product advertising.

Require category-specific evidence, not just an exact quotation. The user
approved tighter filtering of weak readiness signals: generic competitor
comparisons, routine job duties and existing regional coverage are not named
competitor detections or launch events.

**Why:** Live findings quoted real pages but still categorized generic marketing
comparisons and ongoing China/Asia responsibilities as readiness events.

**How to apply:** Apply stricter eligibility to new output and existing displayed
history without deleting retained evidence. Prefer fewer findings to recasting
rejected candidates under another category.
