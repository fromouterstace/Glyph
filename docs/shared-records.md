# Shared signed-in viewing

Leads, Contacts, Companies, Library, and Sequences are shared across **all
signed-in Glyph accounts**, including newly created accounts. This is not an
organization- or team-limited sharing model. The product owner explicitly chose
this scope, including access to Library file contents. These resources are not
publicly accessible.

## Permissions

- Lists and detail pages expose shared business records, with `canEdit` derived
  by the server from the authenticated viewer and stored owner.
- Editing, lead intake/import, upload finalization, sequence enrollment/status
  changes, sending, and Gmail connections remain owner-scoped. A shared contact
  cannot be enrolled by another user, and a shared sequence cannot be used to
  send from another account.
- Library contents can be previewed **and downloaded** by signed-in users. Any
  preview necessarily permits saving or copying the bytes. Pending, retired,
  unverified uploads and ordinary message attachments are not Library files.
  Existing finalized-generation validation still applies.
- Contact activity totals and last-communication dates are shared. Another
  owner's correspondence bodies/excerpts, subjects, message links, individual
  event URLs and histories are not. These are not fetched for foreign contact
  details. The UI explicitly explains the private correspondence boundary.
- Shared sequences include template copy, recipient enrollments and scheduling
  state, not private sent-message links or provider diagnostic errors.
- Opportunities, Emails, Signals, Activity, drafts, mailbox connections and
  credentials are not shared by this change.

The later [automatic Salesforce CRM import](salesforce-crm-sync.md) deliberately
adds signed-in read access to imported Salesforce Leads and Opportunities.
It does not share owner-authored Glyph opportunities or private correspondence.

## Identity and grouping

Contact and lead records retain their original IDs and ownership; equal email
addresses across accounts do not merge records or activity. Booking evidence is
keyed by both owner and email hash. Companies group the shared contacts by exact
business domain, excluding public mailbox domains as before. A viewer's own
company profile is preferred; otherwise a deterministic existing profile is
shown read-only, or the domain supplies the fallback. Writes still update only
the viewer's own profile.

## Enforcement and tests

Shared readers use a PostgreSQL **READ ONLY** transaction with transaction-local
viewer/shared-read context, never RLS bypass or role switching. They are a
narrow authenticated API capability, not a general-purpose owner impersonation
helper. Existing write services and ownership predicates remain in place.
Database isolation provisioning must explicitly account for these selected
shared reads before RLS activation; no policies, roles, production data or schema
are changed at runtime.

Regression coverage must exercise two accounts and an anonymous requester:
shared lists/details and Library bytes; server-derived permission flags;
foreign writes/enrollment/finalization and private message access denied;
ordinary attachments/pending uploads excluded; owner-and-email evidence kept
separate; query/body owner spoofing ineffective; read-only transaction writes
rejected and transaction-local context cleared.
