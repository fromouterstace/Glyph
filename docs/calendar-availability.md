# Calendar availability sharing

## User flow

The signed-in Availability page lets each Glyph user set their time zone,
weekdays, working hours and default meeting length. A user can search up to 14
days at a time for meeting lengths from 15 minutes to two hours, then copy selected
suggestions or insert them into a Gmail or web-composer draft. The suggestions are plain
text; they do not create an invite, reserve a time, or let a recipient book.

Extension v0.6.0 adds **Insert availability** to Gmail's independent Glyph row.
It uses the signed-in companion tab to read the owner's Calendar settings and
find open slots; choose up to five and explicitly insert them into the current
draft. Controls remain outside the message. Existing text, links, quotes,
attachments and Gmail Send remain intact. Adding availability retires previously
prepared tracking, so re-add the glyph afterward. **Custom hours** opens the
owner's settings; **Reconnect Calendar** starts consent without sending anything.

The web composer also has a selector. The recipient chooses a time by replying. Recheck availability before
sending if time has passed since the search.

## Access and privacy

- Calendar access is optional and explicitly authorized for each signed-in
  user's existing, verified Google account. Gmail-only authorization does not
  request Calendar access. The consent flow adds only Google's
  `calendar.freebusy` scope and uses incremental authorization.
- The server uses the authenticated user's encrypted OAuth token to call only
  the Google Calendar `freeBusy` endpoint for `primary`. It does not use the
  workspace-wide Replit Calendar connector.
- Read only busy start/end ranges. Never request or persist event titles,
  descriptions, attendees, locations, or other event metadata.
- Store the user's custom weekly hours and IANA time zone in an owner-keyed
  PostgreSQL row. Compute suggestions from free/busy responses in memory. Return
  no more than the first 30 non-conflicting suggestions.
- Respect local wall-clock hours across daylight-saving changes. Skip a slot if
  its local time cannot be resolved safely. Suggestions are not a guarantee:
  calendar changes can make them stale immediately.
- If Google consent is limited to configured test users or requires verification,
  only eligible accounts can complete the connection; code changes cannot remove
  that Google-side restriction.

## Verification

Tests cover OAuth scope separation and callback state, authenticated owner-scoped
preference reads/writes, free/busy-only API requests, conflict filtering, DST
conversion, bounded suggestions, and insertion into a rich email draft and Gmail
compose fixtures. Bridge tests pin allowed paths, caller identity, same-origin
cookies and trusted Google consent URLs. Native-compose tests cover account
mismatch, draft/quote/attachment preservation, multiple windows, stale work,
tracking invalidation and unchanged Gmail Send. These
tests do not verify the deployed Google OAuth client, production database schema,
or a real user's Google consent.

## Provider failures and rollout

The OAuth project's **Google Calendar API must be enabled**, not just Gmail API.
“Calendar permission approved” means the saved token includes the requested scope;
only a successful Find times request verifies usable free/busy access. Reconnect
remains available even after scope approval.

Provider errors distinguish a disabled API (administrator action), insufficient
scope (reconnect), quota/rate limiting (wait), and other rejections. Log only
Google's HTTP status, a bounded machine reason and a failure classification—not
raw responses, account identities, credentials or event data. A Calendar request
rejection alone must not erase a working Gmail grant. Malformed busy ranges fail
closed; never discard conflicts and offer those times as available.

Publish the app and download the v0.6.0 ZIP, replace the unpacked extension files,
then Reload the extension. A web publish does not update installed browser code.
Verify a fresh Calendar search and a Gmail draft insertion after that rollout;
mocked checks do not establish that Google Cloud configuration works in production.
