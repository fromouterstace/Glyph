# Glyph

Gmail-connected sales email tracking: a glyph is the tracking pixel; tracked links and an engagement feed report pixel-load, link-click, and reply signals—not verified human reads.

[`README.md`](README.md) is the product and setup introduction. The canon below governs durable decisions; neither introductory copy nor dated audits override it.
Use [`docs/index.md`](docs/index.md) for documentation authority and [`docs/safety-status.md`](docs/safety-status.md) for implemented versus unverified safeguards.

## Required product and safety canon

- Read [`docs/glyph-canon.md`](docs/glyph-canon.md) before changing product behavior, ownership, Gmail/extension permissions, event data, tracking origins, security, or test policy.
- `docs/testing-canon.md` defines the enforced test gates; `docs/test-gap-closure.md` records their scope and current limits. Treat dated audit reports as historical, not as current behavior guarantees.
- Use `docs/guardrail-register.md` to identify affected contracts and stop conditions. `docs/authentication.md` distinguishes Clerk sign-in from mailbox consent and requires standalone-tab handoff for embedded authentication; never treat a generic Google 403 as proof of a Gmail test-user restriction.
- `pnpm check:runtime` verifies fresh production web output with actual API auth in an isolated test schema. It requires valid Clerk test configuration; never bypass auth or target production to make it pass.
- Track remediation status in [`docs/security-remediation-roadmap.md`](docs/security-remediation-roadmap.md). [`docs/security-audit-2026-11-05.md`](docs/security-audit-2026-11-05.md) is a dated historical audit snapshot, not evidence that findings remain unfixed or that production has been remediated.
- Preserve Gmail-native Send, verified-mailbox and owner isolation, stable same-origin production tracking, database-backed activity, and truthful non-human-readable signal labels. Never infer pixel opens from clicks or replies, hardcode sample activity, log personal email content/secrets, send live test email, or edit production data without specific user authorization.

## Run & Operate

- Use the configured `artifacts/api-server: API Server` workflow to run the API server on its managed port.
- `pnpm run typecheck` — full typecheck across all packages
- `PORT=3000 BASE_PATH=/ pnpm build` — fast quality gate followed by production artifact builds, not complete release acceptance
- `pnpm check:all` — full local quality/integration/HTTP/smoke/runtime chain; needs development/disposable CI PostgreSQL, valid Clerk test configuration and Chromium for the MCP browser OAuth test. Its runtime harness starts ephemeral servers. `check:http` also owns an isolated API; `check:http:live` and `check:smoke` need their target app running.
- `pnpm check:docs` — offline maintained-command and local documentation-link checks
- `pnpm check:structure` — compiler-resolved Glyph frontend and API source reachability; fail closed on unsupported production import loading, retain intentional manifest/CLI/library entrypoints
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `GLYPH_DATABASE_TARGET=development pnpm --filter @workspace/db run push` — reviewed development connection only, never production. Requires current versioned schema review. No force push; post-merge does not automatically mutate the schema.
- Production schema application is owned exclusively by Replit Publish. Follow `docs/database-safety.md`; no custom production migration runners, deploy DDL, or startup DDL.
- PostgreSQL uses the platform-managed `DATABASE_URL`, or an explicitly configured `GLYPH_RUNTIME_DATABASE_URL` override. Never print/commit either or manually replace platform-managed settings. `GLYPH_REQUIRE_RESTRICTED_DATABASE=1` checks override presence, not permissions; fixtures reject a runtime override. See `docs/database-deletion-protection.md` for unfinished production provisioning and enforcement.

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (API server starts from the generated `dist/index.mjs` bundle)

## Where things live

- `artifacts/glyph` — React web app at `/`.
- `artifacts/api-server/src/routes/glyph.ts` — authenticated draft/send and engagement APIs.
- `artifacts/api-server/src/routes/glyph-tracking.ts` — public token-based pixel and link endpoints.
- `artifacts/api-server/src/lib/gmail.ts` — Gmail connector, mailbox ownership, MIME message generation.
- `lib/db/src/schema/glyph.ts` — Drizzle schema.
- `docs/tracking-data-governance.md` — open/click metadata, classification limits, retention and privacy controls.
- `lib/api-spec/openapi.yaml` — API contract, regenerate with the codegen command above after edits.

## Architecture decisions

- Each Glyph user can authorize one personal Gmail mailbox matching a verified Clerk email. Mailbox switching and send-as aliases are not supported. The original shared connector remains available only to its verified owner during migration; a personal grant, including a disconnected one, must never fall back to that connector.
- Signed-in reads and writes are owner-scoped. Validate the authenticated user's verified email against the selected Gmail mailbox before mailbox access or sending. Never trust a client-supplied owner ID.
- Private dashboard pages and account-data APIs require sign-in; the public landing page contains no account activity. Static empty-state copy and documented first-use setting defaults are configuration, not activity.
- The Gmail extension and secondary web composer support up to 100 unique To/Cc/Bcc recipients on one shared message. Pixel and click signals are aggregate, not per-recipient attribution. Unique opaque pixel/link tokens associate signals with the sent copy, but forwarding, proxies, and scanners prevent proof of reader identity.
- Never automatically retry uncertain Gmail sends: reconcile by RFC Message-ID with Gmail Sent, and require manual review if still uncertain.
- API authentication uses validated Clerk sessions; public token-based tracking endpoints deliberately remain unauthenticated so recipient clients can load images and follow tracked links.
- Use PostgreSQL as the source of truth for messages, tokens, links, events, preferences, and counts. Event counts must come from persisted events; never fabricate or infer opens.
- Normal draft removal, obsolete links and unused valid attachments use retained-state updates, not physical database deletion. Exclude retired resources from active reads and reject stale mutations. Keep normal updates allowed; destructive exceptions require both designated approvers. Production deletion enforcement and the two-person workflow remain unfinished.
- The extension must not store passwords, OAuth/access tokens, cookies, or API credentials. Request only the selected Glyph HTTPS origin; never expand site access without documented review.

## Product

The primary product is a desktop Gmail browser extension. Its Add glyph control augments Gmail's own rich-text compose; Gmail still handles Send and keyboard shortcuts. The web app is the reporting, installation and connection companion. The rich web composer remains secondary. Image caching, proxies, and security scanning make engagement approximate, not guaranteed read receipts.

## Gotchas

- Opt-in email alerts use each owner's verified Gmail mailbox, from and to itself, and work with Glyph closed while the API is running. Consent never backfills old signals. At most one open and one click alert per tracked message, excluding known automation; queued alerts expire after 24 hours and send at most once per minute per owner. Reply alerts remain in-app.
- Notification sends use durable claims and stable RFC Message-IDs. Recover sending/uncertain jobs by searching that owner's Gmail Sent only; absence from search never authorizes a resend. No real test mail without explicit recipient/content approval.

- Use the canonical published HTTPS origin for new real tracking. A blank tracking setting follows the approved connection origin; Preview supports draft editing/saving, not real tracked sends.
- Do not seed live mailbox data or send test emails without the user's explicit confirmation of recipient and content.
- Native extension source is in `extensions/glyph-gmail`; `node extensions/build.mjs` produces the downloadable ZIP at web app predev/prebuild time. Generated PNG icons and ZIP need not be committed.
- The extension asks for optional access only to the selected Glyph origin, then uses an open signed-in Glyph tab as a same-origin cookie-auth bridge. No long-lived app/Gmail credentials are copied into the extension. Keep the tab open for preparation and notifications.
- Native messages start as pending drafts and are confirmed only by exact marker verification in the connected mailbox's Gmail Sent, never by a Send click. Sync searches from the day before the oldest pending draft and resumes Gmail's opaque page cursor across requests and instances; each pass reads at most five candidate messages. It advances only after checking the full page, preserves progress on partial/failing reads, and restarts an expired page cursor safely. Never send native drafts through the API or automatically retry an uncertain send. The cursor table requires the reviewed additive schema to be applied through Publish.
- Browser notifications operate while browser/connection tab are running. Reply detection uses provider-neutral In-Reply-To/References and actual sender addresses, read via the connected sender's Gmail metadata API. Recipient services are unrestricted; non-Gmail sender mailbox connections are separate. It excludes automatic replies, sender followups and delivery reports; never infers opens from replies.
- Reply sync inspects the newest 100 received messages in 30 days and surfaces partial scans/provider failures. It reads headers only, never reply bodies, and never marks provider messages as read. Existing sent records recover their actual RFC Message-ID from Gmail metadata. Bounce reporting remains unsupported.

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
