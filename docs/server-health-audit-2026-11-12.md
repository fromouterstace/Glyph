# Server health audit — November 12, 2026

**Verdict: reachable, with degraded performance and unresolved operational risks.**
No broad outage was confirmed. This is an evidence snapshot, not a continuous
availability guarantee or a claim that every dependency is healthy.

Observations occurred on **November 13, 2026 UTC**, corresponding to the evening
of November 12 in America/Los_Angeles. The production telemetry investigation
was delegated to a read-only reliability investigator; workspace resources,
local probes, database inspection and certificate checks were independently
checked in the main audit.

## Production deployment and observation windows

- Metadata: public Autoscale deployment, successful current build, canonical
  `https://glyph.rocks`, compatibility origin `https://glyph-mail.replit.app`.
- The latest successful build finished at approximately **03:15Z** after creation
  at 03:11Z. The previous success finished at 02:44Z. An older November 11 failed
  build was superseded.
- Current telemetry window: **2026-11-13 03:25:46.889–04:25:46.889Z**.
- Baseline: **2026-11-12 03:25:46.889–2026-11-13 03:25:46.889Z**.
- These are observations of the serving deployment, not acceptance evidence that
  the latest workspace cleanup has been published.

## Findings, in priority order

### 1. Import/sync latency is materially slow

The sampled production hour had **2,007 requests**, with aggregate p95 latency
approximately **11,985 ms**. The preceding day had **47,713 requests** and p95
approximately **5,357 ms**.

| Endpoint family        | Sampled requests |   Mean | Approximate p95 |
| ---------------------- | ---------------: | -----: | --------------: |
| Gmail label import     |              204 | 10.9 s |            10 s |
| Native synchronization |              117 |  5.4 s |            10 s |

Other observed active Glyph API routes were generally below 500 ms p95.
Percentiles are approximate. The telemetry does not document a ten-second
histogram ceiling, and a mean above p95 can result from a small, very long tail.
Do not treat these values as exact durations or a confirmed timeout boundary.

**Next:** collect sanitized, bounded phase timings for import/sync: provider
requests, cooldown/lease waits, database acquisition and processing. Do not infer
CPU exhaustion, increase compute blindly or retry sends to address this.

### 2. Recurring socket-listener warnings need attribution

The investigation found **19** warnings in the sampled hour and **481** in the
preceding day:

> Possible EventEmitter memory leak detected. 11 timeout listeners added to
> [Socket]. MaxListeners is 10.

There were no captured stack frames identifying the attaching code. Attribution
to Clerk proxying, Gmail transport, health checks or platform code is **unknown**.
This is a persistent lifecycle warning, not proof of a memory leak, an OOM or a
specific application fault.

**Next:** capture a bounded warning stack in an approved environment, identify
listener ownership and verify cleanup on success, failure and socket reuse.
Increasing the listener ceiling would hide the warning, not establish a fix.

### 3. Repeated session-token failures dominate the 4xx traffic

The sampled hour had **606 4xx responses** (30.2% of requests). The normalized
Clerk session-token endpoint accounted for **588 4xx out of 651 requests**, with
no endpoint 5xx reported. The preceding day had 14,236 session-token 4xx out of
15,762 requests.

Logs show repeated 404 responses. Successful authenticated Glyph API traffic
argues against a universal routing/authentication outage, but telemetry alone
cannot distinguish expired, missing or otherwise invalid sessions.

**Next:** verify affected-client session recovery while preserving unsaved work.
Do not invalidate all sessions, change accounts-domain DNS, bypass authentication
or merge Preview/production identities based on these counts.

### 4. Startup/drain health diagnostics are not fully explained

Fifteen healthcheck-runner-style diagnostics clustered around **04:23:08–09Z**:
14 reported status 500 (five for `/`, nine for other paths) and one reported a
connection refusal rather than an HTTP response. Artifact startup/listening
messages appeared nearby, and a SIGTERM/draining event appeared at 04:23:14Z.

These were **not request-access records**. No matching request IDs or user/API
access records established that customers received those errors. Their producer
and the affected service/path mapping remain uncertain. Timing does not prove
that an audit GET caused the restart/drain.

Endpoint metrics reported no 5xx on observed routes. The current aggregate 5xx
query returned **no datapoint**, not a confirmed zero. The prior-day aggregate
reported seven 5xx. Similar healthcheck diagnostic clusters appeared previously,
often near successful builds; this does not establish the current cluster's cause.

Subsequent direct root, liveness and readiness checks returned 200. There is no
exposed uptime/restart/availability series proving continuous service.

**Next:** correlate probe diagnostics, startup and drain events by revision and
service before classifying these as a customer outage or marking them harmless.

## Checks that passed

### Production serving and resource observations

- The investigation received 200 from no-cookie GET liveness/readiness and
  GET/HEAD root-document requests on both registered origins. Readiness returned
  `ready`.
- Sampled mean CPU: **1.83%**; memory: **3.20%**; latest observed instance count:
  **one**. Baseline means were 1.76% and 4.26%. These averages do not establish
  peak resource usage, but provide no evidence of sustained resource saturation.
- No current DB-refusal/timeout or OOM signature was found in the investigated
  logs. Production disk metrics returned no points; current startup-latency data
  was absent. Prior-day startup p99 was approximately 7.86 seconds.

### Workspace services and resources

Workspace checks started at approximately **04:21Z**. All three managed services
were running:

| Service           | Listening port | Evidence                                                 |
| ----------------- | -------------: | -------------------------------------------------------- |
| API               |           8080 | Repeated proxied liveness/readiness 200                  |
| Glyph web         |          26253 | Root/Gmail/Contacts/Companies HTML delivery 200          |
| Component preview |           8081 | Actual `/__mockup/` HTML and Vite client JS returned 200 |

Repeated local liveness requests took approximately 4–63 ms; readiness took
11–27 ms. They were low-volume point checks, not a load test. Anonymous private
connection, message and company APIs correctly returned 401 with private/no-store
responses. A SPA fallback returning 200 at an arbitrary path is not proof that
the component-preview server served it; its actual registered prefix was checked.

The inspected API tail contained 90 status-200, three status-401, six status-403
and one status-404 access entries. The 1,000-line tail contained no error-level,
uncaught/OOM or listen-failure marker. These are tail counts, not whole-history
statistics or proof that each 4xx is expected.

- Cgroup memory: approximately **3.25 GiB / 8 GiB**, no recorded OOM/kill events.
- Workspace disk: **1% used**, about 253 GiB available. Inode counts were not
  reported meaningfully by this filesystem.
- Four-core CPU quota; cumulative throttling was approximately 6.8 ms across
  14 periods, not evidence of current sustained throttling.
- Largest sampled process: editor TypeScript server, approximately 1.48 GiB RSS.
  API RSS was approximately 209 MiB; Vite approximately 170 MiB.
- API/web open descriptors were 27/26 against limits of 83,886.

Workspace measurements must not be substituted for production metrics. A
snapshot cannot establish the absence of a memory leak or future saturation.

### Read-only database inspection

The approved production read-only inspection succeeded at **04:24:27Z**:
PostgreSQL **16.16**, database size **9,084,928 bytes**, inspection transaction
read-only `on`. Its statement timeout was `0` and idle-in-transaction timeout
five minutes.

This interface inspects a production read replica; these session settings are
**not the deployed application's pool settings**, and its statistics are not a
writer-load measurement. Application readiness separately demonstrated a bounded
query against the app's configured database. Neither proves restore readiness,
least privilege, every schema invariant or every customer query's health.

### TLS evidence and an inspection-path limitation

- `glyph.rocks` passed hostname/chain validation with Node's bundled public CA
  roots. Its presented certificate was valid through **February 4, 2027**, about
  83 days remaining at inspection.
- The compatibility origin passed normal sandbox trust, but presented a
  **workspace-specific internal-proxy issuer**. A second check restricted to
  bundled public roots failed with `UNABLE_TO_VERIFY_LEAF_SIGNATURE`.
- Consequently, the compatibility-domain check is **not independent proof of its
  public edge certificate or renewal date**. This does not establish that public
  browsers fail: an independent external perspective is needed. Do not change
  DNS/certificates solely because of this inspection-path result.
- Certificate renewal/expiry monitoring was not verified.

## Safeguards reviewed and remaining coverage gaps

Source review found separate liveness/readiness, one-second readiness budgets and
coalescing, and ten-second graceful-drain deadlines. The HTML server explicitly
sets header/request-ingestion deadlines. Those deadlines do not prove every
application handler or upstream call has a bounded execution time.

The current pool constructor supplies a connection string without explicit
application-level pool acquisition/statement budgets. Effective deployed
DSN/provider/role timeouts were not inspected. Readiness's own budget does not
establish global request protection. Explicit budgets are a resilience
recommendation, not a demonstrated cause of this latency.

Gmail OAuth success, real sends, private storage reads/writes, background-worker
freshness, alert delivery and scheduler/notification receipt were not exercised.
No valid user tokens, customer pixels or private messages were requested.
Separate authorized dependency/canary checks are needed to close those gaps.

## Change and approval boundary

No services were restarted or killed, no application/infrastructure settings or
secrets were changed, no mail was sent, and nothing was published. The audit made
read-only requests and a read-only database inspection; existing application
background work could continue independently.

The recommended next work is bounded diagnostic instrumentation for the latency
and listener warnings, followed by evidence-based fixes. Production trace flags,
timeout changes, session resets and publishing need separate authorization.
