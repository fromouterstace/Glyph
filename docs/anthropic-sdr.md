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

The original instructions target Cowork/Claude Code. Glyph adapts them into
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

Automatic new-company research, Apollo enrichment, approval-bound email
sequences and removal of Firecrawl are a separate feature. This workspace
does not enable them or authorize sending.
