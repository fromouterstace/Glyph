# Private document library

The authenticated **Library** navigation item opens `/library`. Users upload
foundational documents and sales assets into two explicit categories. The page
lists only completed files owned by the signed-in account, supports local search
and category filters, and offers private downloads.

## Storage and safety contract

- File bytes go directly to private App Storage through signed PUT URLs. The
  database stores ownership, category, filename, size, content type and an
  immutable finalized storage generation, never the file bytes.
- The library reuses attachment reservations and completion/size verification.
  A nullable `library_category` distinguishes library assets from ordinary email
  attachments. Existing mail attachments are not automatically imported.
- Every library endpoint enforces a valid user/session independently of sibling
  routers. Mutations require a trusted same-origin request. Gmail connection and
  mailbox permissions are not prerequisites for document storage.
- Ownership and library membership are checked before completion and download.
  Pending, retired, quarantined and other users' files are not listed.
- Downloads are forced attachments with private/no-store, nosniff and sandbox CSP.
  No public share links, inline HTML rendering, automatic document execution,
  malware scanning, text extraction or AI indexing are implemented.
- Limits: 10 MiB per file, sharing the existing 100-file/100-MiB retained account
  quota with mail attachments. Incomplete reservations also count. No physical
  deletion or automatic cleanup of valid retained files is introduced.

## Rollout and verification

Schema review 18 adds one nullable column and one category CHECK. It changes no
existing rows and leaves uncategorized email attachments compatible. Runtime
readiness verifies both the new column and the reviewed CHECK expression.
Production changes use Publish; there is no startup/deployment DDL or backfill.

The guarded development push added the column but stopped on a pre-existing
support-index naming collision. Catalog inspection confirmed the partial
application; only the missing reviewed category CHECK was then applied through
the development SQL tool. No support indexes were dropped or recreated, and no
production schema/data was changed.

The database integration gate covers both categories, legacy nulls and invalid
values. Service contracts cover independent authentication/origin checks,
cross-owner isolation, category validation, pending-file visibility, generation
pinning, safe download headers, size rejection and retry-safe finalization.
Frontend tests cover upload sequencing and failure handling. End-to-end smoke
uses a small uniquely named test document and never deletes existing files.
