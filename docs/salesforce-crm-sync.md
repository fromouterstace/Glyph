# Automatic Salesforce CRM import

Glyph automatically mirrors every accessible Salesforce **Lead** and
**Opportunity** into the Salesforce view on `/leads` and `/opportunities`.
The product owner explicitly chose automatic sync and signed-in sharing of
imported opportunities. This is independent of opt-in email-activity exports.

## Source and privacy

- All signed-in users can read the imported directory and status. Anonymous
  requests cannot. Only Glyph administrators can request an early refresh.
- The native Salesforce connection is used for GET requests only. Sync never
  creates Salesforce records, changes source fields, sends mail or enrolls anyone.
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
- Only standard directory fields are cached, not arbitrary Salesforce objects or
  every custom field. Personalization still fetches readable fields through its
  existing permission-checked flow. Optional unreadable directory fields are
  omitted and reported, never invented. Zero amounts and calendar close dates
  retain their meaning; no default currency is assumed.

## Scheduling and recovery

The worker starts with the API and checks every 15 seconds. It processes one
bounded Salesforce page per object per tick, following validated relative query
cursors until `done=true`. A completed scan schedules the next full scan five
minutes later. Search, stage filters and directory pagination query the entire
cached directory, not just the first page.

Checkpoints and 120-second leases are stored in PostgreSQL. Each page and its
cursor commit atomically after connection identity is verified before/after the
provider read. Expired leases fence old workers. Replays upsert the same source
IDs; they cannot create duplicates. Invalid/repeated cursors, missing source
fields and mismatched complete-scan counts stop completion explicitly.

Interrupted scans preserve their cursor and previous records. Rate limits hold
both object scans for the provider cooldown, including manual refresh requests.
An expired/rejected saved cursor restarts safely. Only complete successful scans
mark missing source rows unavailable; no records are physically deleted.
Changing connector organization or user hides previous-principal cached rows
and fences both object jobs before rescanning. Historical rows are retained.

The UI shows partial progress, last complete sync, next scheduled check,
permission omissions and safe errors. Retained rows remain visible after an
ordinary sync failure; an error never means the directory is empty or complete.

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
