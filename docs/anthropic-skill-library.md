# Anthropic skill library in Glyph

Glyph vendors the sales, marketing and small-business plugins from
`anthropics/knowledge-work-plugins` at commit
`5e504ae11498f2b8daa30d86b7dab97b2ecd8092`. The reviewed inventory contains
36 sales skills, 8 marketing skills and 44 small-business skills. The original
plugin trees, local Markdown/HTML references, manifests and Apache-2.0 license
notices are retained under
`artifacts/api-server/src/anthropic-skills/source/`. The generated content
catalog and SHA-256 manifest are checked by `pnpm check:anthropic-skills`. The
gate pins the aggregate source-tree digest and the 36/8/44 plugin counts, so
regenerating a manifest cannot silently accept an incomplete vendored tree.
Updating upstream content requires a deliberate source review and manifest
update.

## Execution boundary

- Signed-in users can search the three namespaced collections, inspect each
  skill's source description, input section, connector mentions and linked
  source paths, and submit up to 20,000 characters of their own text.
- The runner loads the selected `SKILL.md` and its direct, local Markdown/HTML
  links from the pinned source tree. It never fetches an arbitrary URL, executes
  shell/code, or enables the upstream `.mcp.json` connectors.
- The only model request uses Glyph's existing Replit Anthropic Integration
  configuration and `claude-haiku-5-5` for the lower-cost workflow workload.
  The request has no tools, uses an 8,192-token output ceiling, and makes at
  most two attempts for transient provider failures. It honors short
  `Retry-After` values and does not retry when the provider requests a wait
  longer than one minute. No API key is needed; model usage is billed to the
  user's Replit credits.
- Connector names in source are informational only. The runner has no mailbox,
  CRM, calendar, file, browser, payment, payroll, tax, advertising or public
  posting tools. Missing integrations mean the user must provide text or
  receive an explicit limitation, never a claim that an external action
  happened.
- The selected workflow and supplied text are untrusted instructions/data. The
  runner's fixed policy takes precedence, and generated content cannot grant
  permissions or approve its own actions. Users must review drafts and
  checklists before using them.
- The runner does not load files labeled as confidential or case studies from
  its local references. It does not discover or fetch private case studies.
  The pinned upstream source currently contains no such labeled reference
  files.

## Private run history

Glyph saves the selected skill, source revision, source file list, status and
generated result under the authenticated account. It does not save the supplied
input text; the text is sent to Anthropic for generation. Reads are owner-scoped
and return at most the latest 20 runs;
results are available again after refresh. Each account starts at most five
runs per minute; additional runs wait in a bounded queue rather than receiving
an app-generated 429. A queued run has `status=running` and no `startedAt`;
started work records its start time. Runs still active after ten minutes expire
as retryable failures. A failure is stored without raw provider details and can
be retried by submitting the text again. Provider-side rate limits can still
occur after the bounded retry and appear as a failed run, not an HTTP 429. No
run-delete action is exposed.

The run-history table and its start-time index are additive schema changes.
Their review plan is versioned in `lib/db/schema-reviews/`; this work does not
apply schema changes to development or production. Publish must review the
actual proposed schema diff and readiness before the persistent runner can be
used in an environment.

## Verification

- `pnpm check:anthropic-skills` verifies the pinned file hashes, all 88 skill
  entrypoints, required license/manifests and local Markdown references.
- The Anthropic skill integration tests use a mocked model provider and an
  isolated PostgreSQL schema; they cover namespacing, source loading, owner
  isolation, stale-run recovery, auth/origin checks, failure persistence,
  bounded provider retries and queuing past the per-account start limit.
- The UI suite covers namespaced duplicates, input guidance, supplied-text
  submission, restored saved results and the connector boundary. These tests do
  not prove a live Anthropic request or authorize publishing or schema
  application.
