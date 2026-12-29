# Automatic Salesforce CRM import

**Currently paused.** The automatic Lead and Opportunity mirror, including its
Contacted status updates, does not run unless `GLYPH_SALESFORCE_CRM_SYNC` is set
to `enabled` and the app is republished. Mirrored records stay readable and
manual refresh is refused. Activity delivery and calendar conversions are
separate workers and are not covered by this switch.

Glyph automatically mirrors every accessible Salesforce **Lead** and
**Opportunity** into the Salesforce view on `/leads` and `/opportunities`.
The product owner explicitly chose automatic sync and signed-in sharing of
imported opportunities. This is independent of opt-in email-activity exports.

## Source and privacy

- All signed-in users can read the imported directory and status. Anonymous
  requests cannot. Only Glyph administrators can request an early refresh.
- The directory uses the native Salesforce connection. It never creates Salesforce
  records, sends mail or enrolls anyone. The explicitly approved exception to
  read-only access is the email-to-Contacted Lead status rule below.
- Existing Glyph contacts, stages, notes, sequences and private correspondence
  are untouched. They remain available through the **Glyph** source view, with
  their existing read/edit rules. In particular, owner-authored Glyph
  opportunities remain owner-private; sharing imported Salesforce opportunities
  does not authorize sharing those private records.
- Salesforce Status/StageName are source values, not replacements for Glyph's
  funnel terminology. Converted/opted-out/email-less Leads and closed/account-only
  Opportunities remain visible. Source rows are not enrollment authorization.
- IDs are keyed by organization, object type and Salesforce record ID, never by
  email or company. Multiple opportunities for one account remain distinct.
- Standard directory fields and explicitly recognizable company social-profile
  URL fields are cached, not arbitrary Salesforce objects or every custom field.
  Company social fields must identify both the company and a supported platform
  (LinkedIn, Facebook, Instagram, X/Twitter or YouTube). Personalization still
  fetches readable fields through its existing permission-checked flow.
  Optional unreadable directory fields are
  omitted and reported, never invented. Zero amounts and calendar close dates
  retain their meaning; no default currency is assumed.

## Scheduling and recovery

### Logged email advances new Leads to Contacted

Existing and newly logged email activity advances an unconverted new/open Lead
to the connected org's active `Contacted` status (or `Working - Contacted` when
that is its API value). Qualified, nurturing, unqualified, converted and unknown
custom later-stage statuses are never downgraded.

The rule checks closed email Tasks, including archived but not deleted Tasks,
historical Glyph sent/reply logs, and sent/received Enhanced Email relationships.
It does not infer contact from pixel loads, clicks, drafts, planned Tasks, or
matching email addresses. History is paginated and matched by Lead record ID.

Before writing, it renews its fenced worker lease, verifies connector identity,
rereads the Lead and sends a conditional PATCH containing only `Status`.
Conflicts and lost responses cause a fresh read rather than a blind write retry.
Glyph displays the subsequently confirmed Salesforce value. Up to 20 Leads per
source page are advanced in a pass; remaining eligible Leads are reconsidered on
subsequent full scans.

Permission, history-access, validation and unconfirmed-write failures are shown
in the existing sync status without hiding successfully imported records.
Provider rate limits still hold both source jobs for their cooldown.

The automatic worker starts with the production API and checks every 60 seconds.
Preview does not start a second automatic Salesforce CRM poller against the
shared connector. Explicit provider-backed operations still use quota checks.
Preview labels this paused state, disables source refresh, and rejects direct
refresh requests rather than pretending an unattended job will run.
The worker processes one
bounded Salesforce page per object per tick, following validated relative query
cursors until `done=true`. A completed scan schedules the next full scan five
minutes later. This is a per-object checkpoint schedule, not a per-minute
Salesforce-call limit or a global org-usage budget. Search, stage filters and
directory pagination query the entire cached directory, not just the first page.

Checkpoints and 120-second leases are stored in PostgreSQL. Each page and its
cursor commit atomically after connection identity is verified before/after the
provider read. Expired leases fence old workers. Replays upsert the same source
IDs; they cannot create duplicates. Invalid/repeated cursors, missing source
fields and mismatched complete-scan counts stop completion explicitly.

Interrupted scans preserve their cursor and previous records. Rate limits hold
both object scans for the provider cooldown, including manual refresh requests.
The provider recognizes HTTP 403 `REQUEST_LIMIT_EXCEEDED` as quota exhaustion,
not a permissions failure. Daily-quota holds start at 15 minutes; HTTP 429 holds
start at one minute. Failed recovery probes double the delay up to 24 hours;
valid longer `Retry-After` seconds or HTTP dates are never shortened. This is
backoff, not a promise that Salesforce's rolling org-wide quota has recovered.

All Salesforce reads, identity checks and writes consult the same PostgreSQL
checkpoints before calling the connector. Encoded `rate_limited:<seconds>` error
state retains the last backoff duration without a schema change; a `:probe`
suffix marks a reserved recovery request. Holds survive
server restarts and coordinate instances sharing this database. They cannot
coordinate a separate Preview database, other apps, or external integrations.
After expiry, one data request holds a 30-second recovery-probe reservation.
Successful identity reads do not reset the data-API quota backoff. Requests
already in flight may finish; late successes cannot clear newer holds.
No transport operation is automatically replayed. Quota deferrals do not consume
the activity export's limited delivery attempts, and uncertain writes retain
their existing manual-review behavior.

An expired/rejected saved cursor restarts safely. Only complete successful scans
mark missing source rows unavailable; no records are physically deleted.
Changing connector organization or user hides previous-principal cached rows
and fences both object jobs before rescanning. Historical rows are retained.

The UI shows partial progress, last complete sync, next scheduled check,
permission omissions and safe errors. Retained rows remain visible after an
ordinary sync failure; an error never means the directory is empty or complete.

## Company directory

Synced Leads populate the shared Companies directory without becoming sendable
Glyph Contacts. A business email suffix is the primary grouping/matching key;
the Salesforce website domain and, finally, a stable company-name identity are
fallbacks when no business email domain is available. Existing mirror rows use
the same email-first grouping on reads, so no data backfill is needed.

The Salesforce Company value supplies the display name, with the domain as a
fallback. Source website URLs take precedence over an explicitly labeled,
unverified `https://<email-domain>` suggestion. Every website-suggestion flag
must be a boolean, including Salesforce-only groups without a website.

Collect company social platforms across all matching available Leads, choosing
the newest nonblank profile per platform deterministically. A blank custom field
must not hide a populated alternate company field for the same platform.
Owner-authored profile links take precedence for their platform and do not hide
other Salesforce platforms. Keep supported-host HTTPS validation; never guess
social URLs, fetch external enrichment, or use personal social-profile fields.

Regression tests exercise authenticated list/detail responses for null and empty
websites, each list sort, email/website domain mismatches, older mirror keys,
cross-Lead social links, and empty versus populated alternate source fields.
Readiness and anonymous smoke alone cannot establish these signed-in responses.

## Schema and access provisioning

Schema review `0025` adds two empty tables, primary keys, checks and a directory
index. No startup/publishing DDL or automatic destructive migration is added.
Readiness validates every new column and required key/index/check semantics.
Review the additive database diff when publishing.

Shared readers use the existing PostgreSQL READ ONLY shared-viewer transaction.
The internal mirror writer sets the transaction-local
`glyph.salesforce_crm_sync=true` capability; it is never supplied by a request.
Before activating FORCE RLS, provisioning for these two tables must permit
authenticated shared-context reads and capability-scoped worker writes, without
DELETE/TRUNCATE grants. This prepared context is not a claim that production
roles or RLS policies have been provisioned.
