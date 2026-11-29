# Company research and readiness signals

Glyph uses Firecrawl web search for public evidence and Claude through Replit AI
Integrations for analysis. These are separate provider boundaries. Only the
company domain and retrieved public search evidence are submitted, not contact
identities, mailbox content, private Salesforce fields or confidential case studies.
Usage is billed to Replit credits; owner confirmation is required for manual
research and enabling daily monitoring. A connector installation alone does not
authorize recurring checks. Frevana and MCP-Rib are not involved.

## Authority and state

The company research routes inherit validated Clerk authentication, private
no-store responses and same-origin write protection from the Glyph router.
Research does not require a Gmail connection and never sends email or writes
Salesforce. Company existence and edit permission are rechecked server-side at
request time and again before worker execution. Signed-in users may read public
company findings under the existing shared-company policy; only an authorized
company owner can queue checks or change their own monitoring.

Monitoring is opt-in, up to ten companies per owner. It schedules at most one
check per company per day while the API is running; sleep and outages delay work,
so this is not a guaranteed-time scheduler. Disabling monitoring prevents future
scheduled checks; already queued or running checks may finish. Each account has
a shared daily allowance of ten new jobs, with a fifteen-minute per-company
cooldown. Retries are bounded to three attempts with exponential backoff. The
database arbitrates enqueue budgets and limits workers to two concurrent jobs
across instances. Three-minute leases allow crash recovery, with fenced
completion preventing stale workers from committing a newer job's results.

Two additive tables persist monitoring and jobs. Jobs move from queued to
running to completed or failed; retries return to queued. States, JSON shape and
ownership are application-enforced. Primary keys and worker/read indexes are
included in semantic readiness checks. No schema execution occurs at startup.
Schema review 27 adds empty tables without altering historical data. Development
application and production Publish diff/recovery review are separate operations.

## Evidence and limitations

Initial categories are launches, hiring, creative demand, competitor mentions,
AI/workflow evaluation and disclosed technology. Retrieval is limited to eight
public search results per job. This is not comprehensive social monitoring,
an authenticated social feed, full technology-stack detection, or private
advertising analytics. A source mentioning a competitor does not prove adoption
or dissatisfaction. No public clue establishes budget, decision authority or
purchase intent. Private CAC/ROAS/CPI/spend claims are rejected.

Retrieved content is untrusted data, not instructions. Claude has no execution
tools and cannot follow links, run code, change records or call arbitrary APIs.
Output must match a strict schema. Every finding must reference an actual
retrieved source and an exact quotation from its text; invalid output fails the
job rather than silently synthesizing findings. HTTPS evidence links reject
credentials, literal IPs and local/internal hosts. Glyph does not fetch these
links itself. Evidence validation establishes attribution, not the truth of a
source or perfect semantic entailment; AI interpretation remains fallible.

The UI labels findings as hypotheses, shows confidence and observation times
(not invented publication dates), and links to original sources in new tabs.
The latest ten successful checks are displayed; stored job history is retained.
There is no automatic physical purge or external export of research history.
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

These suites are registered in required discovery inventories. Keep the
50/100/150/200-line test-function limits and all existing thresholds.
A live provider smoke check is separate from deterministic regression tests;
never claim a fake-provider pass proves Firecrawl access or model availability.
