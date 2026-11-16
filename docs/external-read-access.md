# External read-only access

Glyph can issue an owner-authorized credential for a trusted external service,
including McpRib. This is **not** a Clerk session, an OAuth authorization flow,
an automatic connection to Frevana, or permission to access another account.

## User consent and credential lifecycle

Open Settings → External read-only connections while signed in to the intended
Glyph environment. Review the data disclosure and create a credential. Glyph
offers the credential once through Copy, with an explicit manual-reveal option;
its default masked field contains no raw credential value. Store it only in the receiving service's
secure credential store. Never send it through chat, email, a URL, browser
storage, analytics, or logs. Glyph stores only its SHA-256 digest.

Credentials expire after thirty days. At most five may be active per owner.
Create a replacement before expiry, update the receiving service securely,
verify an allowed read, and revoke the old credential. There is no automatic
renewal or refresh token. Revocation is retained-state and blocks subsequent
requests immediately; it does not cancel a request already authorized or erase
data a recipient service previously downloaded.

## Server-to-server contract

Use the current published Glyph HTTPS origin, not Preview. Production and
development have independent data and credential stores. For each request send:

```http
Authorization: Bearer <GLYPH_READ_ONLY_CREDENTIAL>
```

Only these routes accept the scoped credential:

| Method | Path                                    | Result                                                      |
| ------ | --------------------------------------- | ----------------------------------------------------------- |
| GET    | `/api/glyph/external/connection`        | Credential ID, label, scope and lifetime; no owner identity |
| GET    | `/api/glyph/external/snapshot?offset=0` | Owner-scoped sales metadata                                 |

Snapshot returns `offset`, `limit: 50`, `messages`, `contacts`, and `activities`.
Each collection is independently ordered and paginated with the same offset;
increment by 50 until all arrays are shorter than 50. Requests are live views,
not a consistent multi-request export; concurrent changes can shift pages.
Offset must be an integer from 0 through 100000. Other query keys are rejected.
Activity types and the `automated` flag retain their original meanings: pixel
loads and link requests are not verified reading or recipient identity.

The fixed `sales:read` scope permits:

- Message ID, subject, primary recipient email, status and sent time.
- Contact ID, first/last name, email and email domain.
- Activity ID, message ID, type, timestamp and automation classification.

It excludes message bodies/HTML, Cc/Bcc lists, tracking tokens, destination URLs,
files and object paths, Calendar access, credentials, settings and admin data.
No send, sync, booking, mark-read, upload or arbitrary upstream request is
available. Companies can be grouped from contact email domains; this initial
contract does not expose saved company profiles.

The gateway accepts GET only, including rejecting implicit HEAD. Missing,
expired, revoked and invalid credentials return 401. Unsupported gateway paths
return 404 for valid credentials; mutations return 405. Browser cookies,
caller-supplied owner/role headers and `X-Glyph-Session-Token` do not establish
gateway identity. Normal Glyph APIs continue to require their existing Clerk
session and applicable mailbox/origin checks.

## McpRib / Frevana handoff

The separate McpRib application must implement a distinct credential mode:

1. Receive/store the scoped credential securely under the authenticated
   connecting user's identity, never as a shared global tenant credential.
2. Pin the allowed Glyph HTTPS origin and the two exact GET paths above.
   Do not forward the credential to arbitrary URLs or follow cross-origin
   redirects. Do not accept caller-supplied authorization overrides.
3. Attach the credential as `Authorization: Bearer …`, not a Clerk session.
4. Verify `GET /api/glyph/external/connection`, then perform one permitted
   `GET /api/glyph/external/snapshot?offset=0` through its read-only tool.
5. On 401, stop and request secure credential replacement. Do not fall back to
   browser cookies, another user's credential, a server key, or a broader session.

McpRib's previously described `X-Glyph-Session-Token` mode is different. Installing
this Glyph feature does not update McpRib or prove that a cross-app request works.
No actual customer credential or private data was sent there during development.

## Database and verification boundaries

The additive `glyph_read_access` table and reviewed indexes retain revoked grants.
No existing records are rewritten or deleted. Production schema changes use
the normal Publish process only. Readiness checks the added columns, primary key
and indexes; it is not relaxed to admit missing access-control storage.

The credential lookup is a deliberately narrow capability boundary before an
owner is known; sales queries then use owner-bound transactions and explicit
ownership predicates. This does not activate PostgreSQL RLS or attest provider
permissions, third-party retention, remote storage, or McpRib's implementation.
