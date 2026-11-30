# Company research and readiness signals

Glyph uses Apollo company enrichment and Claude's native web search/fetch through
Replit AI Integrations, followed by separate Claude analysis. Firecrawl is no
longer an application research dependency. An account-wide connector or verbatim
upstream skill reference is not uninstalled or rewritten by this change. Only the
company domain and public company evidence are submitted, not contact
identities, mailbox content, private Salesforce fields or confidential case studies.
Usage consumes Apollo and managed AI/web-tool credits; owner confirmation is required for manual
research and enabling daily monitoring. A connector installation alone does not
authorize recurring checks. Frevana and MCP-Rib are not involved.
The personal Anthropic key is not a fallback, and Anthropic MCP is not required.
Managed configuration is checked before any paid Apollo lookup.

## Authority and state

The company research routes inherit validated Clerk authentication, private
no-store responses and same-origin write protection from the Glyph router.
Research does not require a Gmail connection and never sends email or writes
Salesforce. A consented new-company check, or an explicitly confirmed manual
request, can produce a private three-email draft, never approval or enrollment.
Missing offering context/evidence is visibly insufficient rather than ready.
Ordinary periodic monitoring does not authorize additional paid outreach drafting.
See [human approval](anthropic-sdr.md#company-outreach).
Company existence and edit permission are rechecked server-side at
request time and again before worker execution. Signed-in users may read public
company findings under the existing shared-company policy; only an authorized
company owner can queue checks or change their own monitoring.

Monitoring is opt-in, up to ten companies per owner. It schedules at most one
check per company per day while the API is running; sleep and outages delay work,
so this is not a guaranteed-time scheduler. Disabling monitoring prevents future
scheduled checks; already queued or running checks may finish. Each account has
a shared daily allowance of ten new jobs, with a fifteen-minute per-company
cooldown. Retries are bounded to three attempts with exponential backoff. The
database arbitrates enqueue budgets and limits research and outreach drafting
to two combined concurrent jobs across instances. Three-minute leases allow crash recovery, with fenced
completion preventing stale workers from committing a newer job's results.
Scheduling rechecks due state under the owner lock rather than comparing an
exact PostgreSQL timestamp after a JavaScript Date round-trip, which loses
sub-millisecond precision.

Monitoring and jobs persist separately from private SDR preferences/discovery/drafts.
Jobs move from queued to
running to completed or failed; retries return to queued. States, JSON shape and
ownership are application-enforced. Primary keys and worker/read indexes are
included in semantic readiness checks. No schema execution occurs at startup.
Schema review 27 added monitoring/jobs; review 29 adds private SDR storage and
retained source evidence without deleting history. Development
application and production Publish diff/recovery review are separate operations.

## Evidence and limitations

Initial categories are launches, hiring, creative demand, competitor mentions,
AI/workflow evaluation and disclosed technology. Apollo performs one company
enrichment lookup, plus at most one three-item jobs page and one three-item news
page when an organization ID is available. Each can consume an Apollo credit;
plan permissions and limits still apply. Only selected company fields are kept,
never Apollo personal contact records. Native collection permits one search and
three page fetches, starting with the official homepage, within a 90-second
source-stage deadline. Apollo calls also have 15-second deadlines and 256-KiB
response bounds. News/search snippets only identify candidate URLs.
Greenhouse/Lever pages are official only when linked from a successfully retrieved
company page. Failed native tool blocks and model narratives imitating fetched
pages are not evidence. Retained evidence is reused after analysis failures;
an interrupted acquisition can consume source credits again on its bounded retry.
This is not comprehensive social monitoring,
an authenticated social feed, full technology-stack detection, or private
advertising analytics. A source mentioning a competitor does not prove adoption
or dissatisfaction. No public clue establishes budget, decision authority or
purchase intent. Private CAC/ROAS/CPI/spend claims are rejected.

Retrieved content is untrusted data, not instructions. Only acquisition gets
native search/fetch tools, restricted to approved public domains. Separate
analysis and email-drafting requests have no tools. None can run code, send mail,
change CRM records or call arbitrary action APIs.
Output must match a strict schema. Every finding must reference an actual
collected source and an exact quotation from its text; invalid output fails the
job rather than silently synthesizing findings. HTTPS evidence links reject
credentials, literal IPs and local/internal hosts. Glyph does not fetch these
links directly from its application server. Evidence validation establishes attribution, not the truth of a
source or perfect semantic entailment; AI interpretation remains fallible.

The UI labels findings as hypotheses, shows confidence and observation times
(not invented publication dates), and links to original sources in new tabs.
The latest ten successful checks are displayed; stored job history is retained.
There is no automatic physical purge or external export of research history.
Page-verified findings require exact quotations from successful native fetched
documents. Apollo evidence remains `provider_reported` / `apollo`, is explicitly
attributed in the summary and capped at low confidence. Reported technologies
are not independently verified internal adoption or purchasing intent.
Apollo source links identify an authenticated provider endpoint and may require
authorized API access; they are not public-page verification links.
All findings retain source-kind and observation metadata. Search snippets alone are rejected.
Closed job pages are excluded; third-party and undated openings are not certified
as current. An official listing is an observation, not a guarantee of availability.
Legacy history without page verification remains visibly unverified. Platform
customers' projects are not corporate launches; Kickstarter campaign routes and
its campaign-focused homepage are excluded from corporate evidence.
Retrieving a page does not certify every claim or establish buying intent.

### Readiness-category filtering

Competitor findings must name a tracked vendor in the quoted text, not merely
compare the company to unnamed alternatives. The ordinary verb "make" does not
identify Make.com; Profound requires explicit AI/search/vendor context.
Launch findings require explicit announcement or completed launch/market-entry
language in the quote. Routine job responsibilities, conditional expansion
language, existing regional coverage and capability slogans are not events.
These conservative checks supplement the model's semantic instructions; they
are not a complete factual entailment proof.

Filtering happens after structural and quote validation, before storing new
model output. It also applies to current and historical API views so previously
saved weak candidates stop appearing. Underlying job rows, source quotations,
completion timestamps and monitoring settings are not rewritten or deleted.
Valid hiring and other supported categories remain visible. Zero eligible
findings is a successful research outcome, not a reason to invent or relabel
unsupported candidates.

Operational logging uses fixed classifications, never raw provider bodies,
prompts, credentials, URLs or exception payloads.

## Regression and release evidence

- `scripts/test-company-research.mjs` checks exact attribution, unsupported
  findings, duplicate outputs, private metrics and unsafe evidence links.
- `scripts/tests/company-research.integration.test.mjs` uses isolated PostgreSQL
  and fake providers for authentication, shared reads, owner-only writes,
  consent, jobs, budgets, leases, retries and monitoring opt-out.
- `artifacts/glyph/tests/company-research.test.tsx` checks confirmations,
  read-only controls, polling, cache invalidation, failures and evidence display.
- SDR policy, approval/queue integration and review UI suites also protect the
  research-to-draft boundary; see [Anthropic SDR](anthropic-sdr.md).

These suites are registered in required discovery inventories. Keep the
50/100/150/200-line test-function limits and all existing thresholds.
A live provider smoke check is separate from deterministic regression tests;
never claim a fake-provider pass proves Apollo access, native tool availability
or factual correctness.
