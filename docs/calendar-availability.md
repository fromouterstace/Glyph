# Calendar availability sharing

## User flow

The signed-in Availability page lets each Glyph user set their time zone,
weekdays, working hours and default meeting length. A user can search up to 14
days ahead for meeting lengths from 15 minutes to four hours, then copy selected
suggestions or insert them into a web-composer draft. The suggestions are plain
text; they do not create an invite, reserve a time, or let a recipient book.

The composer uses the same selector, so sharing does not require leaving the
draft. The recipient chooses a time by replying. Recheck availability before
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
conversion, bounded suggestions, and insertion into a rich email draft. These
tests do not verify the deployed Google OAuth client, production database schema,
or a real user's Google consent.
