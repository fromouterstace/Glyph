# Anthropic SDR skill workspace

Glyph adapts the complete sales, marketing and small-business skill library from
[Anthropic's knowledge-work plugins](https://github.com/anthropics/knowledge-work-plugins).
The pinned revision contains 88 skills: 36 sales, 8 marketing and 44 small-business.
Names are plugin-qualified, so similarly named skills do not collide.

## What runs

Each request first presents Claude with all 88 catalog descriptions. It chooses
one to six pertinent skills, treating the UI selection as a starting hint rather
than a restriction. Outreach routing prioritizes research, buyer understanding,
personalization, email copy and sequences; other tasks can select from any plugin.
Unknown, duplicate, oversized or malformed selections fail explicitly rather than
silently falling back to a single skill. Both selection and drafting use AI credits.
The result lists the exact skill instructions loaded.

The workspace loads those skills' actual instructions, their local resources,
and referenced pinned Markdown resources, deduplicated and bounded to 300,000
characters per request. All 269 upstream files, including
licenses and connector descriptions, are retained verbatim in the server bundle.
SHA-256 hashes, the reviewed revision, skill counts and local Markdown links are
checked offline. An upstream update requires explicit source and policy review;
there is no runtime GitHub fetch, executable plugin install or auto-update.

The original instructions target Cowork/Claude Code. Generic skill runs adapt them into
supplied-data analysis and plain-text drafts, not a desktop agent. Missing
connectors, live browsing, file creation and external actions remain unavailable.
Skills needing spreadsheets, decks or connected systems return clearly labeled
draft text/checklists or ask for missing inputs; they do not pretend to export
files or complete operations. Financial, legal, tax and HR outputs require review
and are not professional advice.

## Data and permission boundaries

The skill catalog requires sign-in. Run creation and history inherit Glyph's
authenticated, same-origin, private-no-store boundary. A run is accessible only
to its authenticated owner, never through the shared company read policy. Optional
company context includes only an existing company's name/domain and saved public
research findings; access is checked again during execution. It never fetches
mailbox contents, contact identities, private CRM fields or confidential case
studies. Supplied context is explicitly disclosed as being sent to Claude.

Each run requires confirmation of sending context and usage charges. Claude uses
the existing Replit AI Integrations connection and credits; the personal Anthropic
key is not silently selected. The runner exposes **no tools** and has no send,
post, payment, CRM-write, booking, shell or arbitrary-fetch dispatcher. Model and
upstream content cannot authorize an action. Model output is untrusted plain text,
rendered inertly, and no workflow is represented as an executed external action.
Glyph's application policy outranks the adapted source instructions.

## Persistence and operation

Schema review 28 adds private skill-run storage without deleting or rewriting
existing records. No schema is applied at startup. Development application and
production approval/grants/recovery review are separate. Database readiness
checks include the new table, primary key and queue/idempotency indexes.

Runs move from queued to running to completed/failed. A per-owner advisory lock
enforces twenty requests per rolling day and two pending runs. Owner-scoped request
keys make ambiguous client retries idempotent and reject changed-input reuse.
Database leases fence stale workers and limit execution to two concurrent jobs
across instances. Transient provider failures retry at most three total attempts
with exponential backoff. Invalid or incomplete provider output fails safely.
Each request has a sixty-second provider deadline and a bounded context/output.
Sleep or restarts can delay execution; schedules are not guaranteed.

The latest fifty runs are visible, with saved inputs/results and explicit retry.
Records are retained, not physically purged. Provider calls happen outside
database transactions. Logs use fixed error codes, never prompts, results,
credentials or raw provider errors.

## Attribution and maintenance

Upstream files remain unmodified in the bundled JSON snapshot; the Glyph loader,
application policy and UI are adaptations maintained separately. The snapshot
includes the Apache-2.0 license and plugin license files. The catalog links each
skill to its exact upstream revision.

`node scripts/import-anthropic-skills.mjs` is a maintenance-only, pinned import,
not a runtime command. Run completeness, policy and integration suites after
reviewing any change. Ordinary regression gates never contact Anthropic.

## Company outreach

The **Company outreach** tab and each company's private outreach panel are
separate from generic skill runs. Research uses
[Apollo and Claude native tools](company-research.md), not Firecrawl. Generic
skill requests still cannot execute tools, approve drafts, enroll or send.
All 88 catalog descriptions are considered when selecting the most pertinent
instructions for the three-email drafting task; the loaded skill IDs and pinned
revision are retained with the result.

### Consent, discovery and usage

New-company automation defaults off, is owner-specific and requires offering
context plus explicit usage consent. Enabling atomically baselines the owner's
current profile/contact-derived company domains without paid backfill.
Discovery uses the same owned-domain union as Companies, covering manual
profiles and every import/sync that materializes contacts. Persisted domain
identity prevents duplicate work on refresh/re-import/restart. Paused-period
additions are baselined on re-enable; previously consented pending work remains.
Recently completed research can be reused rather than paying to research the
same newly discovered company twice.

Limits are ten research requests and twenty outreach-generation requests per
owner per UTC day, with at most three attempts and lease-fenced backoff.
Each source attempt can use three Apollo credits, one native search and three
fetches; analysis, skill routing and drafting also use managed AI credits.
Source snapshots are retained before analysis so analysis retries can reuse them.
Research and outreach generation share a two-job cross-instance concurrency
limit; drafting is not starved behind the research queue.

Pausing stops future automatic work, not already-submitted or explicitly
requested manual work, separately enabled daily monitoring, or enrolled emails.
Manual research confirmation discloses possible private draft generation when
offering context exists. Ordinary periodic monitoring does not itself authorize
additional outreach drafting. Missing context/evidence or exhausted usage limits
produce explicit insufficient/failed states, never a silently ready draft.
No confidential internal files or private contact identities go to the model.

### Review, approval and explicit enrollment

Each ready draft has exactly three editable email bodies/delays and one shared
thread subject. Follow-ups keep the first subject, matching actual Gmail delivery.
Recipients are selected from the authenticated owner's real contacts, up to 200.
The preview resolves every recipient's copy server-side and lets the human
inspect individual recipients, formatted HTML and the plain-text fallback.
Body edits remove an obsolete HTML alternative. Polling and stale-response
refreshes must not discard unsaved edits.

A server-HMAC preview token binds owner, draft, revision, copy, all recipient
identities/resolved-copy hashes and delays. Approval requires explicit confirmation
and a matching current token; changing contact data also invalidates a stale
preview. Approval creates only a paused sequence and zero enrollments. Editing
or regenerating clears approval and pauses its bound sequence. Sequence/draft
locks use a consistent order to avoid concurrent review/enrollment deadlocks.

Enrollment is a separate explicit action that rechecks the current approved
revision atomically. Generic sequence enrollment cannot bypass the SDR review
path; a client `approved` flag is not authority. Direct sequence copy edits are
rejected in favor of the SDR review editor. Enrolled drafts are immutable;
replaying enrollment is idempotent and cannot resume a later human pause.
Archived sequences are never resurrected by approval or enrollment.

Actual sending reuses Glyph's Gmail ownership, tracking, per-recipient thread,
reply-stop, pacing and uncertainty paths. Every step's recipient/copy snapshot
is checked against the saved approval before creating its tracked message.
Last-known Salesforce Lead email opt-outs in the connected organization block
preview, approval, enrollment and dispatch. This is not a live-freshness guarantee
or a new global one-click unsubscribe registry; opt-out replies stop follow-ups
through existing reply handling. Pixel loads do not prove human reading.
Preview/development enrollment remains intentionally unavailable because it
would send real mail; the published-origin and own-Gmail checks are not bypassed.

### Storage and regression boundaries

Review 29 adds three empty private tables, six queue/identity indexes and two
research columns. State/approval rules are application-enforced; this does not
certify production RLS, grants or migration activation. Existing histories are
retained. No schema changes run at startup, no production DDL is performed, and
publishing remains a separate user action.

`test-sdr-outreach-policy.mjs`, `sdr-outreach.integration.test.mjs` and
`sdr-outreach.test.tsx` cover signed previews, ownership, consent, discovery,
leases, exact approval, invalidation, bypass denial and review state. They are
pinned in discovery inventories. Provider mocks are not evidence of live
service access; bounded real-data checks and one focused no-send browser pass
are separate verification layers. Keep the 50/100/150/200-line test budgets.
