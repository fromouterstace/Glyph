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
  There are no public share links, inline HTML rendering, automatic document
  execution, text extraction or AI indexing.
- Limits: 10 MiB per file, sharing the existing 100-file/100-MiB retained account
  quota with mail attachments. Incomplete reservations also count. No physical
  deletion or automatic cleanup of valid retained files is introduced.

## File security gate

Library and web-composer files share the same server-side gate. Raw uploads first
land in private storage, not in the available library. New finalization requires:

1. Safe filenames and a format/MIME allowlist: PDF, TXT, CSV, PNG, JPEG, WebP,
   DOCX, XLSX and PPTX. Executables, scripts, active web files, macro-enabled
   extensions, archives, legacy Office formats and disguised names are blocked.
2. Inspection of actual, generation-pinned bytes. Text must be valid UTF-8.
   Office packages are inspected without extracting files; encryption, macro
   binaries, ActiveX, embedded objects, duplicate/unsafe paths, excessive entry
   counts, expansion and compression ratios are rejected.
3. Cloudmersive Advanced Virus Scan with all unsafe-content allowances explicitly
   disabled, followed by Advanced Content Disarm and Reconstruction (CDR).
4. Explicit clean CDR response metadata, a bounded binary response, local
   reinspection and another antivirus scan of the reconstructed output.

Missing configuration, unavailable services, unsupported sanitizer formats,
timeouts, oversized responses, malformed verdicts or any threat verdict block
release. There is no unchecked-file fallback or automatic external retry. A
confirmed rejected new upload retains its private original and retired metadata;
a temporary failure leaves it pending for an explicit retry.

Set **`CLOUDMERSIVE_API_KEY`** through Replit Secrets, with access to both Advanced
Virus Scan and Advanced CDR. Never put it in a frontend variable. Until configured,
new reservations and document access fail explicitly; the rest of the app and
database readiness do not pretend that the optional provider is configured.
The operator approved Cloudmersive processing full file contents. Upload controls
disclose that processing; filenames sent to the provider are generic.

Existing files are not bulk rewritten or deleted. Every application download and
web-email attachment read uses the gate, including pre-existing finalized files.
Original bytes, storage generation and original-size metadata remain unchanged;
only reconstructed bytes are returned. Their size or formatting may differ.
Actual reconstructed attachment sizes are checked again before a Gmail send.
An unsupported pre-existing file can remain listed but cannot bypass inspection.

Processing has a 30-second provider deadline, two concurrent jobs globally and
one per owner. Identical in-flight work is deduplicated. Positive reconstructed
results are cached for five minutes within 50 MiB, scoped to owner, file,
generation and metadata; every hit still verifies retained source bytes/hash and
scanner configuration. Failures are never positive-cache entries. Source
downloads disable transparent decompression and remain size-bounded.

These controls reduce risk; they are not a guarantee that a file is harmless.
Mocked provider tests do not establish that the configured account has working
API access. Provider activation requires a real harmless-file smoke test after
secure configuration. Native Gmail uploads that never enter Glyph's upload API
are outside this gate.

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
