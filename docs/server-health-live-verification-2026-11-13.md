# Production reliability verification — November 13, 2026 UTC

**Initial verdict at 05:48Z: the reliability update was not evidenced as live.
All four original findings remained open.** No publishing, infrastructure changes, credential changes,
production data writes or schema changes were performed during this verification.

## Deployment evidence

The deployment service reports a successful, public Autoscale deployment at
`https://glyph.rocks`, with `https://glyph-mail.replit.app` as its compatibility
origin. The read-only reliability investigator found the latest successful build
was created at 04:20:20.863Z and updated at 04:23:26.528Z. Its request logs continued
through 05:49Z. This is newer than the previous audit's 03:15Z build, but build
metadata alone does not identify which source changes it contains.

Independent direct GETs around 05:48–05:52Z found the following on **both** origins:

| Check                                         | Result                                      |
| --------------------------------------------- | ------------------------------------------- |
| `/healthz`                                    | 404 HTML, missing `Cache-Control: no-store` |
| `/api/healthz`                                | 200 JSON, `no-store`, CSP present           |
| `/api/readyz`                                 | 200 JSON, `no-store`, CSP present           |
| `/api/glyph/messages`, without authentication | 401 JSON, `private, no-store`               |
| `/`                                           | 200 HTML, `no-store`, CSP present           |

`pnpm check:published https://glyph.rocks https://glyph-mail.replit.app` failed
on the required `/healthz` check for both origins. This is a release-verification
failure, not evidence that API liveness, private-route authentication or the root
document is down. The smoke runner stops further checks for each failed origin;
it must pass in full after publishing.

The investigator also found no `service` field or slow-operation phase diagnostics
in the latest revision's inspected logs. Together with the missing web health
endpoint, this does not establish deployment of the tested reliability update.

## Latest production findings

The read-only investigator compared 04:48:51–05:48:51Z with the preceding 24 hours
ending at 04:48:51Z. These are observational windows, not a controlled benchmark.

| Finding                 | Latest evidence                                                                                                                | Status |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------ |
| Import/sync performance | Aggregate p95 11.642 s versus baseline 5.497 s; label import 196 requests, mean 11.36 s; native sync 117 requests, mean 5.43 s | Open   |
| Listener warnings       | 18 in the latest hour; 28 in the latest revision; no originating stack/module captured                                         | Open   |
| Clerk refresh failures  | Filtered logs showed 602 of 666 session-token records were 404; authenticated Glyph traffic also succeeded                     | Open   |
| Platform probes         | Latest revision included 15 startup probe-style failures at 04:23:08–09Z, without paired customer access evidence              | Open   |

Endpoint percentiles for import and sync were approximately 10 seconds; this does
not establish an exact duration or a histogram ceiling. Log and endpoint-metric
counts differ because they are different data sources and selections.

Four label-import requests returned 502 at 04:58:06Z, with a generic deferred
import message and response-finalization stack rather than the originating
failure. The investigation did not make Gmail provider requests. The underlying
cause of these 502 responses remains unestablished.

The original platform probe cluster and a separately logged SIGTERM/draining
event at 04:38:19Z do not establish causality or a customer-facing outage.
Session-token 404s do not distinguish missing from expired sessions and do not
establish a universal authentication outage.

## Required next step and closure criteria

1. Publish the tested workspace update through the normal Publish flow.
2. Confirm the new serving revision, then run the complete published smoke gate
   on both origins. `/healthz` must return the expected JSON with `no-store`.
3. Confirm live service attribution, operation-phase timing and bounded warning
   diagnostics before using their absence as evidence.
4. Compare traffic-bearing windows for import/sync latency and error rates.
   Attribute any remaining 502s from originating diagnostics.
5. Exercise socket reuse in live traffic and inspect remaining warning locations.
   A warning-free short window does not prove elimination.
6. Diagnose affected Clerk sessions without logging session identifiers or tokens,
   resetting all sessions, hiding 404s or losing unsaved work. The application
   API-401 recovery behavior does not fix the SDK's independent token-refresh loop.
7. Correlate startup/drain probes by revision and service. A passing current health
   check does not explain historical probe failures.

Workspace tests and a successful Publish are prerequisites, not substitutes for
these production acceptance checks. Do not close these findings based only on a
lint pass, local smoke run, fast public GET or aggregate successful-build status.

## Subsequent observation after the 05:53Z release

A subsequent read-only investigation identified a successful build created at
05:50:09.305Z and updated at 05:53:06.761Z. New API service attribution and operation
timings were present afterward, superseding the initial observation that those
diagnostics were not evidenced as live. The main agent did not initiate publishing.

Ten operation records through approximately 06:01Z included eight label imports
and two native scans. Two import outliers took approximately 13.2–13.5 seconds:
provider work accounted for 6.2–6.5 seconds and storage for approximately
6.4 seconds. Other imports took approximately 1.9–2.5 seconds. Native scan timers
reported 9.6–11.0 seconds, almost entirely provider work, while the corresponding
complete routes took approximately 20.4–20.5 seconds. Reply work outside those
timers remains a diagnostic gap; these observations do not establish a provider
fault or a statistically supported performance improvement.

No listener warning appeared in the roughly eleven-minute new-revision sample.
That is insufficient evidence of elimination. Clerk token 404s and startup
probe-style failures continued. The complete published smoke gate still failed
on `/healthz` returning 404 on **both** origins at approximately 06:00Z, despite
healthy API liveness. Do not attribute this missing route solely to an unpublished
build now that API diagnostic changes are demonstrably live.

Additional workspace-only optimizations subsequently passed deterministic
integration checks: ten healthy personal-Gmail reads used zero locking token
transactions, and ten concurrent ownership checks for one owner used one fresh
verification. Expired-token refresh serialization, write transactions,
revocation/generation checks and sequential mailbox-change detection remain
required. These work-count results are not production timing measurements.
