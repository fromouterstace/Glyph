# Personal Gmail connections

## Incremental reply-check latency

The HTTP native-sync route shares one 1,500 ms elapsed-work budget across
native-send and reply scans, starting before their own mailbox verification
(after the parent router's ownership check). A slow native
phase cannot start a fresh reply-scan budget. Ownership is still freshly checked
before returning cached results or a skipped reply check. Skipped reply scans
report partial results and are not cached, allowing the next request to retry.
Each scan also retains its own budget for callers outside this route.

Personal Google connection sync reads (Sent search/full messages, reply search/
headers, and conversation-header recovery) have a 2,000 ms cancellation signal.
The signal starts after the scan's mailbox lookup and applies through the
personal transport's read queue, token acquisition, fetch and response-body read.
Waiting callers can cancel before their read takes its turn; the queued entry
then skips provider and token work without releasing an earlier active read or
breaking serialization. Cancellation during rate-limit spacing also prevents
the provider read. Token acquisition and an already-started spacing wait are
not themselves interruptible; an expired signal prevents the subsequent fetch
from completing. It is combined with, not
substituted for, the existing 10-second Google transport timeout. Send/write
requests do not receive this shorter timeout and are never automatically retried.
Timed legacy connector reads use the SDK's `createProxyFetch` adapter rather
than `proxy`, which drops cancellation signals. The same 2,000 ms signal covers
the mailbox read queue, provider fetch and response-body read. Connector
identity minting/listing and ownership/profile checks remain outside this
transport bound. Writes retain their existing adapter, timeout and retry
behavior. This is not a hard whole-request deadline.

The native Sent scan also stops starting candidate work after 1,500 ms and
checks at most one five-ID Gmail page per pass. Gmail page tokens are stored
durably per owner and hashed mailbox identity under a short lease. The query
starts one calendar day before the oldest pending draft, with exact timestamp,
mailbox, recipient and marker checks still required for confirmation. A page
cursor advances only after every listed candidate is checked; partial work and
provider failures leave it resumable, while an expired token resets the scan to
the first page. Cached candidates do not consume the five uncached full-message
read budget. Unconfirmed drafts remain pending; no failed read is treated as a
confirmed send. The additive cursor table is schema review 35 and becomes
available only after the supported schema-release flow applies it.
Slow or failed HTTP sync requests record request-correlated native and reply
phase durations, covering both sequential phases rather than only their inner
provider calls. The request timing starts after the route's authentication and
same-origin checks.

The parent router's ownership guard is measured separately for HTTP native-sync
requests as `native_sync_ownership`, with request-correlated duration and
`mailboxMs` fields. Successful guards under one second stay quiet; denied or
failed checks are recorded without owner IDs, mailbox addresses, credentials,
or provider error bodies. This measurement does not skip, cache, or weaken the
guard and does not extend the scan budget to cover it. It is diagnostic only,
not an additional latency bound.

Reply checks share a 1,500 ms elapsed-work budget across conversation-header
recovery and reply scanning. Once it expires, no new header read or search page
starts; the response reports a partial check. Completed writes are retained.
Later syncs recover unchecked conversation rows and reuse the existing header
cache to advance reply scanning. This is not a hard HTTP deadline: an already
started provider request or storage operation finishes normally, and required
mailbox verification can still exceed the elapsed-work budget. No send is retried
by this budget. Slow or failed reply checks emit fixed-field stage timings
without identities, email content, URLs or provider error text.

## Scope

Each signed-in Glyph user can explicitly authorize one Gmail account. Its Google
profile address must match a verified email on that user's Clerk account.
Web sending, native-send verification, provider-independent reply detection and
extension compose checks select that user's connection on the server.

Multiple To/Cc/Bcc recipients remain supported. Multiple sending mailboxes per
Glyph user, mailbox switching and Gmail send-as aliases are not implemented.
Disconnect preserves the mailbox binding, messages, attachments and signal history.
Existing public pixels/links keep working. A Gmail request already in flight may
finish after disconnection.

The old project connector is retained only for its existing verified owner until
they migrate. A personal connection—even a disconnected/revoked one—always takes
precedence; it never falls back to the shared connector. Migrating legacy records
checks their original mailbox and retains reply deduplication identity.

## Google setup and launch requirements

Enable the Gmail API in the Google Cloud project. If users will opt into Calendar
availability, also enable the Google Calendar API. Create a Web application OAuth
client and configure the consent screen with:

- `https://www.googleapis.com/auth/gmail.readonly`
- `https://www.googleapis.com/auth/gmail.send`

Calendar access is optional and initiated from Glyph's Availability page. That
flow adds only `https://www.googleapis.com/auth/calendar.freebusy`; Gmail
authorization alone does not request Calendar access. Use the same verified
owner-bound Google connection. Never use the workspace-wide Calendar connector
for user data.

The exact redirect URI is the configured `GLYPH_GMAIL_OAUTH_ORIGIN` followed by
`/api/glyph/gmail/oauth/callback`. The configured production origin is
`https://glyph.rocks`; the registered callback must therefore be
`https://glyph.rocks/api/glyph/gmail/oauth/callback`.

Store `GOOGLE_GMAIL_CLIENT_ID` and `GOOGLE_GMAIL_CLIENT_SECRET` in Replit Secrets.
Do not substitute the Replit-managed Clerk keys or personal Gmail passwords.
Preview and other origins link to the configured production Gmail page; they
cannot begin real authorization against a different environment.

Google classifies Gmail read access as restricted. Follow its applicable consent
verification, limited-use and security-assessment requirements before broad public
rollout. Until approval, use Google's configured test-user audience. Testing-mode
Google refresh tokens may expire and require renewed consent.

A Google-hosted `403` or `access_denied` during consent is an OAuth-project
audience/configuration response, not an application API response. For a project
still in testing mode, the Google Cloud OAuth project owner must add the signing-in
account to the test-user audience. Publishing Glyph cannot grant that Google-side
access. Confirm Gmail/Calendar API enablement and the registered redirect URI
separately when the account is already an approved tester.

References:

- https://developers.google.com/identity/protocols/oauth2/web-server
- https://developers.google.com/workspace/gmail/api/auth/scopes

## Security and lifecycle

- OAuth initiation and disconnect require Clerk authentication, an active session
  and a same-origin browser write. Callback state is bound to that owner/session,
  the canonical origin and a ten-minute expiry; PKCE uses S256.
- PostgreSQL stores only a hash of OAuth state and an encrypted PKCE verifier.
  Claimed callbacks cannot be replayed; reconnect/disconnect invalidates pending
  and already-claimed callbacks before credentials can be committed.
- Tokens are encrypted with AES-256-GCM and owner-bound associated data. The key
  is purpose-derived with HKDF from the existing `SESSION_SECRET`. This secret
  must remain stable; changing it makes saved credentials unreadable and users
  must reconnect. Never log tokens, authorization codes or raw provider errors.
- Refresh takes a PostgreSQL row lock to serialize refresh/disconnect across
  processes. Missing grants, token decryption failures, revoked grants and
  generation changes fail closed. Gmail writes are never retried automatically.
- Disconnect erases local credentials first and separately attempts Google
  revocation. If Google revocation fails, UI says so and directs the user to
  remove access in their Google Account. It never restores local credentials.
- Authorization/Sent/header caches include connection generation; read budgets
  are scoped to the mailbox. Reply deduplication identity remains stable across
  same-mailbox reconnects and legacy migration.
- Calendar tokens retain their granted scopes. Availability calls use only the
  authenticated owner's token and Google's primary-calendar `freeBusy` endpoint.
  Busy ranges are used in memory to compute suggestions and are not stored;
  event details are never requested. Only custom weekly hours/time zone are
  persisted in the owner's availability row.

## Verification and publishing

The OAuth integration suite uses isolated PostgreSQL and mocked Google/Clerk
boundaries; it never sends real email or uses actual Google credentials.
It covers state/PKCE/session/owner validation, scopes, encrypted storage,
multi-owner sending, Sent/reply isolation, extension sender mismatch, refresh,
disconnect/reconnect races, revocation, throttling and non-retried sends.
UI tests cover preview routing, configuration errors, explicit disconnect and
Calendar draft insertion. Calendar tests cover incremental free/busy scope
consent, owner-isolated settings, busy-time filtering, timezone/DST conversion
and bounded suggestions. Anonymous HTTP checks include all new authorization
routes.

Publish applies the new PostgreSQL relations to production. Workspace tests
cannot prove the registered Google client or consent-screen configuration is
correct. After publishing, a controlled account must complete Google consent,
send to an approved test recipient, and confirm the native-send/reply journey.
Do not describe that external journey as verified until observed.
