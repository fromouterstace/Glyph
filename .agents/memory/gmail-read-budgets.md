---
name: Gmail read budgets
description: Shared connector quotas, honest paused scans and partial progress
---

Rate limits belong to the connected Gmail mailbox, not to an individual dashboard tab or authenticated owner. Account for native-send checks, reply scans and profile reads together. Never solve read throttling by automatically retrying sends or other writes.

**Why:** A reply-header batch produced HTTP 429 while the UI framed the result as a failed reply check. Concurrent readers can amplify the limit, and an all-or-nothing batch can postpone already-fetched reply matches.

**How to apply:** Respect provider retry windows; stop upstream requests during cooldown; preserve successful matches before a later read fails; distinguish paused/partial checks from proof that no replies exist. Process-local protection alone is not a cross-instance or restart-persistent quota guarantee.

Bound synchronous imports by requesting smaller provider pages, not by fetching
a full page and discarding entries beyond a local cap.

**Why:** Provider reads and per-message storage are both latency contributors.
Increasing concurrency can exhaust shared mailbox quotas, while truncating a
page and advancing its token silently loses correspondence.

**How to apply:** Keep reads sequential, preserve durable cursors across partial
failures, and test complete multi-page scans. Smaller requests trade backfill
speed for shorter synchronous work; they are not a wall-clock latency guarantee.

Share overlapping ownership verification only while the same owner's check is
pending, not through a new success/failure TTL.

**Why:** Reducing concurrent verification work should not delay detection of a
mailbox switch or retain a transient authorization failure.

**How to apply:** Always remove settled checks, isolate owners and keep a
sequential mailbox-switch regression alongside concurrency work-count checks.

Use elapsed-work budgets as well as read-count limits for synchronous mailbox
scans, and disclose partial results rather than claiming a complete reply check.

**Why:** A latency alert was dominated by one successful serial sync despite low
resource use; count limits alone did not constrain time spent on variable-cost
provider reads and storage. Telemetry did not identify an upstream fault.

**How to apply:** Share the request's budget across sequential scan phases rather
than resetting the allowance for each phase. Keep fresh ownership checks even
when scans are skipped, and do not cache a skipped reply check as completed.
Stop starting work when the budget expires, retain completed
writes and resumable evidence, and let in-flight writes settle. Do not present
this as a hard HTTP deadline or use abandoned promises to simulate cancellation.

Active read cancellation must reach the actual HTTP transport and response body.
Do not shorten write timeouts or add retries to improve read latency.

**Why:** A soft scan budget cannot interrupt a slow active read. Connector
cancellation support differs by SDK method: the proxy method drops the signal,
while its fetch adapter preserves it. Treating the whole SDK as uncancellable
hid a supported remedy. A transport default must not replace a shorter signal.

**How to apply:** Verify the exact shipped adapter with the real SDK, stubbing
only authentication and raw fetch; cover response headers, body and auth-refresh
paths. Preserve credentials and pending evidence after timeouts. Disclose
uncancellable identity and database costs separately from provider-read limits.

Cancel waiting callers without releasing an active mailbox read's queue slot.

**Why:** A fetch deadline does not by itself stop a caller waiting behind a
different read. Abandoning the queue tail on cancellation would instead permit
overlapping reads and defeat mailbox quota protection.

**How to apply:** Reject only the cancelled waiting caller, retain its inert
entry in queue order until the earlier read settles, and skip its provider work.
Once work starts, transport cancellation owns termination; do not race active
work against an independently rejected promise or apply this to sends.
