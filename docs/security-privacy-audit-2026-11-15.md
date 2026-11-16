# Security, secrets and personal-data audit — November 15, 2026

## Bottom line

No recognizable live credential was found in the inspected source, local Git
history or public application text. That is bounded scanner evidence, not proof
that every possible secret format is absent.

It would be incorrect to say there is no personal information in source:
the checked-in admin allowlist contains one personal email address, and the
protected-operation policy identifies two approver email addresses. Values are
deliberately omitted here. No customer email/body/file payload was found in the
published application text examined.

Production database isolation remains application-enforced: a fresh read-only
catalog check returned 18 Glyph tables, zero with RLS enabled and zero with
FORCE RLS. No database data, schema, roles or credentials were changed.

## Findings and bounded remediation

| Priority                                             | Finding                                                                                                                                                                                           | Outcome                                                                                                                                                                                                                                                                                                            |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| High when Preview is accessible to untrusted parties | Vite's strict filesystem default still allowed the pnpm workspace root. A request without a Clerk session returned a known internal documentation marker through `/@fs/…/docs/authentication.md`. | Restricted Preview to browser sources, public assets, required client code and dependencies. Added explicit sensitive-file exclusions and real HTTP regression fixtures. The previously accessible document returned 403 after the change. Replit's separate Preview access policy was not independently attested. |
| High, separate existing boundary                     | All 18 production Glyph tables have RLS disabled.                                                                                                                                                 | Confirmed by catalog metadata only. Did not enable RLS without the staged owner-context/restricted-role rollout.                                                                                                                                                                                                   |
| Medium                                               | Personal addresses remain in `.replit` admin configuration and `docs/database-deletion-protection.md`.                                                                                            | Reported, not erased: silently removing or substituting them could change admin authorization or weaken designated-approver requirements. A controlled move out of source must preserve both meanings.                                                                                                             |
| Medium, defense in depth                             | The build secret check followed imports, which could miss a worker or orphaned public asset.                                                                                                      | Added a recursive text scan of build output, including unreferenced workers/assets; reject public source maps and symlinks. Existing extension ZIP inspection remains active.                                                                                                                                      |
| Medium, packaging minimization                       | Uploaded diagnostic documents and screenshots were ignored by machine-level Git settings, but were not explicitly excluded from release packaging.                                                | Added project-owned Git and release-image exclusions for `attached_assets/`. No uploads were deleted or moved.                                                                                                                                                                                                     |
| Existing hardening limit                             | Enforced CSP constrains framing, objects, base URLs and inline event attributes, but the full script policy is report-only.                                                                       | Not mislabeled as complete XSS prevention. No policy was weakened or promoted without compatibility evidence.                                                                                                                                                                                                      |

The Preview fix does not stop deliberate imports of private data into browser
code: anything intentionally compiled into a client bundle is public. New
uploads must not be imported wholesale through an asset alias. Private Library
files continue to use authenticated owner-bound content endpoints.

## Secret and personal-data inspection

- Fresh dependency, static-security and privacy/dataflow scanners completed with
  zero findings before remediation. Final static and privacy scans also
  completed with zero findings; dependencies did not change.
- Examined 706 tracked text files at the start of this audit using redacted
  recognizable-credential and email-pattern checks. Secret-looking database
  URLs were confined to the isolated CI/test database fixtures; no live
  credential was established from them. Known environment secret values were
  not read, compared or printed.
- Checked 2,477 reachable local Git text blobs for the selected recognizable
  credential formats, with zero matches. This does not inspect unreachable Git
  objects, remote refs not present locally, hosted logs or third-party caches,
  and is not a history-rewriting or credential-rotation operation.
- Email-pattern candidates in tests included synthetic consumer-domain examples,
  RFC Message-ID strings and URL-userinfo rejection cases. They are not
  established customer records; do not blindly rewrite fixtures and invalidate
  their domain/security semantics.
- Expanded the public credential detector with Google API keys, AWS access-key
  IDs, Slack tokens and JWT-shaped strings. Synthetic negative controls require
  rejection without printing the matched value. Public Clerk publishable keys
  remain deliberately permitted; they are not server credentials.
- Existing request serialization strips query parameters and token-bearing
  tracking/booking/session path values. Header redaction and classified rather
  than raw error logging remain intact. This is not a claim that historical
  platform/provider logs contain no personal or pseudonymous identifiers.

## Public observations

Deployment metadata identified `https://glyph.rocks` as the public primary
origin and `https://glyph-mail.replit.app` as its alias.

The primary-origin check inspected the HTML shell and 46 reachable JS/CSS
resources. No recognizable credential was found. The two email-like matches
were the identity vendor's corporate support address in its bundled error
messages, not a Glyph customer's address.

The separately fetched public PDF worker and packaged extension also passed
recognizable-credential checks. That covers 49 public resources including the
shell and archive; archive entries were inspected by the existing ZIP checker.

HEAD requests to `.env`, `.replit`, Git configuration, a documentation path and
the documentation `/@fs/` path returned 404. Anonymous HEAD requests to Messages,
Contacts, Library and admin summary returned 401 with private/no-store and
nosniff. The sampled primary responses carried HSTS with a two-year max age.
These observations do not certify every TLS configuration or every possible URL.

On the alias, the sampled environment/configuration/document/filesystem paths
also returned 404; Messages and Library rejected anonymous HEAD with 401.
Sampled alias responses likewise carried nosniff and two-year HSTS.

Production uses the explicit static-resource allowlist rather than Vite. The
development exposure must not be described as a demonstrated production leak.
Nor do scanner results establish that no one previously accessed Preview.

## Authentication and storage boundaries

- Private API data remains protected by Clerk identity and owner-bound services;
  admin summary has its additional server-side admin check.
- A valid Glyph Clerk session JWT can be supplied as Bearer authorization for
  private reads. This is source-level confirmation, not live token provisioning
  or a completed McpRib integration. Origin checks on writes are browser-CSRF
  protection, not independent service authentication. See
  [authentication](authentication.md).
- Google consent remains separate from Glyph authentication. No OAuth state,
  provider code, session token or customer tracking token was requested.
- Library/attachment reads require owner authorization and pinned object
  generations; previews use inert content/local PDF rendering. The inspected
  API has no generic unauthenticated object-bucket browsing route.
- Bucket IAM, direct object ACLs, remote branch rules, successful backup
  restoration and provider-side auth settings were not independently certified.
- Automatically returned runtime logs included a database TLS-mode deprecation
  warning. It is not proof of an unencrypted or currently unverified connection;
  effective certificate validation and future driver-mode behavior still need
  separate verification. No connection string was read or silently rewritten.
- The production secret inventory did not contain
  `GLYPH_RUNTIME_DATABASE_URL`. This does not determine the effective connection
  role's privileges by itself; do not claim least privilege from it.
- No integrated malware scanner, content-disarm service or universal DLP
  redaction pipeline was established. An authenticated upload can legitimately
  contain personal information; this audit did not read or export customer
  documents to claim otherwise.

## Verification

Initial coherent validation passed lint, formatting, TypeScript, 492 unit checks,
115 contracts, 172 frontend cases, 19 gate controls, a fresh production build,
the production-server HTTP checks and 277 API HTTP/auth cases plus smoke.
The new Preview fixture suite contributes 16 cases, including denied plain/raw
requests and continued browser/client/dependency access.

After the recursive build-output changes, lint, documentation/structure checks,
all 496 unit cases, 19 gate controls and the enhanced build/extension check
passed. Unchanged frontend/runtime evidence from the first pass remains valid;
the new build check also passed against that fresh output. Sign-in rendered
successfully after restarting Preview; the developer-file denial appeared in
workflow logs as expected.

These are complementary validation runs, not a live authenticated-user journey
or proof of a quantified regression rate. No test-size limits, coverage
requirements, origin rules or authorization checks were weakened.

No production write, real send/booking, customer file read, history rewrite,
secret rotation or automatic publishing was performed.
