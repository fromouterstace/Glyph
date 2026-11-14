# Safeguard status and evidence boundaries

This is a conservative map of checked-in mechanisms and evidence requirements,
not a live production attestation. Recheck the implementation when changing a
row. Record the environment, revision, UTC time, procedure and sanitized outcome
for new operational evidence; never include secrets, account addresses, cookies,
message bodies, pixel tokens or signed URLs.

| Protection                     | Implemented mechanism / local evidence                                                                                                                    | What remains separate                                                                                                                                                                                |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Private account data           | Validated Clerk identity, owner-scoped queries, service isolation tests and route-discovered invalid-identity HTTP probes                                 | Successful live sign-in and current deployed authorization must be verified independently. Static HTML/JS delivery is not private account-data access.                                               |
| Public exceptions              | Pixel/link tokens, health/readiness, landing/static resources and auth bootstrap are intentionally reachable without sign-in                              | Public resources must never expose account lists, credentials or customer payloads. Public token requests are signals, not verified identity.                                                        |
| Browser-security headers       | Production HTML server, GET/HEAD build contracts, asset/ZIP checks and fresh-build runtime gate                                                           | Verify actual HTTPS responses, TLS and edge HSTS on canonical and alias origins after publishing. Minimal CSP is not complete XSS prevention.                                                        |
| Secret/file exposure           | Explicit web-resource allowlist, synthetic existing forbidden-file fixtures and recognizable-secret scans of delivered assets                             | No scan establishes the absence of every possible secret format or undiscovered exposure.                                                                                                            |
| Email HTML and bundle boundary | Read-only email markup is rebuilt from an inert DOM allowlist; composer/editor chunks are deferred and size-limited; API production maps omit source text | Renderer tests and local release artifacts do not prove safety for every possible email-client/browser behavior or establish a published production state.                                           |
| Data-loss prevention           | Reviewed append-only schema history, destructive-plan blockers and Publish-only managed production schema path                                            | Target-specific recovery evidence, isolated-clone rehearsal and the actual Publish diff remain mandatory manual prerequisites. A lint pass is not recoverability.                                    |
| No physical deletion           | Normal application removal uses retained state; restricted-role behavior is proven in isolated tests; catalog permission preflight exists                 | Production restricted credentials, grants and operation-specific two-person approval are not activated by checked-in code or a presence flag. Verify authorized provisioning before claiming a lock. |
| Tenant isolation in PostgreSQL | Owner checks and relationship constraints supplement application validation                                                                               | Do not claim database-enforced row-level security, all attachment invariants or comprehensive least privilege from application tests. Production enforcement remains separately unverified.          |
| Uncertain sends                | Durable claims, stable RFC IDs, reconciliation and no automatic retry                                                                                     | A timeout, killed process or absent Gmail Sent search result is not proof a send or write rolled back. Live provider recovery needs controlled evidence.                                             |
| Test/release gates             | Required discovery, selected-source coverage, 50/100/150/200-line limits, negative controls and isolated runtime verification                             | Not whole-app coverage, a clean production bill of health or a quantified <1% regression risk.                                                                                                       |
| GitHub enforcement             | Workflow requires fast/build, database and runtime stages; missing runtime test keys fail                                                                 | GitHub test secrets, required statuses, branch protection and actual job execution must be verified remotely. Fork PRs without secrets do not receive a false-green runtime result.                  |
| Monitoring                     | Scheduled anonymous delivery and denied-write probes plus incident workflow are checked in                                                                | Scheduler activation, issue permissions, notification receipt and observed failed/recovery runs are not established by a workflow file.                                                              |
| Company social profiles        | Manually saved HTTPS links open the selected platform in a new tab; suggested sites and domain-derived identities are labeled                             | No automatic profile discovery, embedded feeds, social API connection or TikTok support is implemented. Link validation does not verify company ownership.                                           |
| Retention and erasure          | Archived/retired records and attachments preserve history with documented limits                                                                          | No promised universal retention period, automatic database purge or complete account-erasure/export contract. Do not silently invent one.                                                            |

See [security activation](security-activation.md) for staged script-source
protection, structural RLS checks, the remote branch-policy checker and the
user-confirmed seven-day PITR setting. None is proof that production RLS,
restricted credentials, a complete script policy, restoration or remote branch
enforcement has been activated and verified.

## Before claiming a gap closed

- Identify whether the statement is policy, code behavior, local verification or
  remote verification. Do not interchange them.
- Link the relevant [contract](index.md) and executable gate where applicable.
- Give the tested environment and observation time for operational claims.
- State missing evidence, access or approvals rather than assuming success.
- Preserve explicit approval boundaries for publishing, real email, customer
  tracking requests, production changes and protected-operation exceptions.
