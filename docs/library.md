# Shared signed-in document library

The authenticated **Library** navigation item opens `/library`. Users upload
foundational documents, sales assets, and four cohort types: Inbound Copy,
Outbound Copy, Sequitor Copy and Other. The page lists only completed files
across signed-in accounts, supports local search and cohort filters, and
offers authenticated previews and downloads. See [shared access](shared-records.md).

## Storage and safety contract

- File bytes go directly to private App Storage through signed PUT URLs. The
  database stores ownership, category, filename, size, content type and an
  immutable finalized storage generation, never the file bytes.
- The library reuses attachment reservations and completion/size verification.
  Nullable `library_category` and `library_cohort` fields distinguish library
  assets from ordinary email attachments. Cohort selections are stored in the
  new cohort field while retaining their broad sales-asset classification.
  Existing mail attachments are not automatically imported.
- Every library endpoint enforces a valid user/session independently of sibling
  routers. Mutations require a trusted same-origin request. Gmail connection and
  mailbox permissions are not prerequisites for document storage.
- Ownership and library membership are checked before completion. Downloads
  require sign-in and finalized Library membership, not ownership. Pending,
  retired, quarantined and ordinary message attachments are not listed.
- Download responses remain forced attachments with private/no-store, nosniff
  and sandbox CSP. The in-app preview fetches the same authenticated,
  immutable-generation bytes and renders PDF pages locally to a bounded canvas,
  allowlisted raster images, and text as inert React text. SVG and office/archive
  formats are not embedded; unsupported types remain downloadable. No third-party
  viewer or public share link is used.
- PDFs use a lazy-loaded, bundled PDF.js renderer and matching same-origin worker,
  not a native PDF iframe (Chromium disables its built-in viewer in sandboxed
  frames). Document scripts, links, forms and attachments are not activated;
  only page graphics are rendered. Page navigation bounds bitmap memory, parse
  and render failures show explicit errors, and Download original remains
  available. Closing cancels render work and destroys the worker. Do not fix
  preview errors by removing download CSP, nosniff or access checks.
- Limits: 10 MiB per file, sharing the existing 100-file/100-MiB retained account
  quota with mail attachments. Incomplete reservations also count. No physical
  deletion or automatic cleanup of valid retained files is introduced.
- These controls do not scan for malware, redact sensitive data or reconstruct
  clean documents. A completed upload means the storage/size/generation contract
  passed, not that a file is harmless. Do not label files virus-free or send
  private bytes to an external scanner, analytics service or viewer without a
  separately reviewed processing and privacy contract. Downloads can still
  contain active content when opened in another application.

## Rollout and verification

Schema review 18 added the original library category and schema review 20 adds
one nullable cohort column and a CHECK permitting only the four supported cohort
values. Both preserve existing rows and uncategorized email attachments. Runtime
readiness verifies the reviewed column and CHECK. Production changes use Publish;
there is no startup/deployment DDL or backfill.

The guarded development push added the column but stopped on a pre-existing
support-index naming collision. Catalog inspection confirmed the partial
application; only the missing reviewed category CHECK was then applied through
the development SQL tool. No support indexes were dropped or recreated, and no
production schema/data was changed.

The database integration gate covers both original categories, all four cohorts,
legacy nulls and invalid values. Service contracts cover independent
authentication/origin checks, cross-owner reading and owner-only writes, category validation,
pending-file visibility, generation pinning, safe download headers, size
rejection and retry-safe finalization. Frontend tests cover upload sequencing,
cohort preservation, safe text rendering, local PDF rendering and pagination,
error and cancellation handling, image preview
and unsupported-format fallback. End-to-end smoke uses a small uniquely named
test document and never deletes existing files.
