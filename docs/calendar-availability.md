# Calendar availability sharing

## User flow

The signed-in Availability page lets each Glyph user set their time zone,
weekdays, working hours and default meeting length. A user can search up to 14
days at a time for meeting lengths from 15 minutes to two hours, then insert
selected suggestions into a Gmail or web-composer draft.

Extension v0.7.0 adds **Insert availability** to Gmail's independent Glyph row.
It uses the signed-in companion tab to read the owner's Calendar settings and
find open slots; choose up to five and explicitly insert them into the current
draft. Controls remain outside the message. Existing text, links, quotes,
attachments and Gmail Send remain intact. Adding availability retires previously
prepared tracking, so re-add the glyph afterward. **Custom hours** opens the
owner's settings; **Reconnect Calendar** starts consent without sending anything.

The web composer has the same selector. Plain suggestions can be copied from the
Availability page; recipient-bookable links require a separate, explicit
**Enable booking links** action and Google consent. Each message gets one
owner-scoped offer link with up to five selected times. The recipient opens the
link, chooses one slot, enters their name and email, checks the confirmation box
and submits **Confirm time and send invitation**. Glyph then creates one event on
the sender's primary calendar and asks Google Calendar to send the invitation.
No event or invitation is created when the page is merely opened.

Offer links expire after 30 days and can be used for one booking. The raw link is
a bearer capability: anyone who has it can try to book, so share it only with
intended recipients. A GET (including link scanners) never creates an event.
The offer stores the link hash and a hash of the guest email, not the guest's
name or raw email; the event and invitation themselves are stored by Google.
New bookings also enqueue a separate confirmation email addressed to both the
organizer and the guest, using the organizer's existing Gmail send permission.
The outbox encrypts recipient details with booking- and owner-bound authenticated
encryption; it clears that payload after Gmail accepts the message. It retains
delivery state and the provider ID, without tracking pixels. Pending deliveries
survive restarts. A sending/uncertain delivery is reconciled by its stable
Message-ID, never blindly resent. Calendar acceptance and Gmail acceptance do
not prove that an invitation or confirmation reached either inbox.

New meeting titles are **[guest's name] - Frevana**. Unsaved schedules default to
**America/Los_Angeles**. Recipient booking pages and confirmation emails display
Pacific time with the appropriate PST/PDT offset; stored instants are unchanged.
Saved custom schedules keep their explicit time zone. Historical appointments
are not shifted, renamed, or automatically emailed by this update.

Glyph checks current working hours and Google busy ranges again at submission,
and blocks overlaps with another Glyph booking for the same owner. Google
Calendar does not provide an atomic “insert only if still free” operation, so a
manual Calendar edit can still race with the final check.

If Google creates the event but its response or Glyph's database commit fails,
a retry may find that the same event now makes the time busy. Glyph reconciles
the deterministic event ID, exact start/end instants and guest email before
marking that booking complete; it must not insert a second event or accept a
cancelled, mismatched or malformed event as confirmation.

## Access and privacy

- Free/busy access is optional and explicitly authorized for each signed-in
  user's existing, verified Google account. Gmail-only authorization does not
  request Calendar access. The consent flow adds only Google's
  `calendar.freebusy` scope and uses incremental authorization.
- Booking links need an additional explicit consent for
  `calendar.events.owned`. Google grants this scope the ability to create,
  change and delete events on calendars the user owns. Glyph's booking flow uses
  it only to insert a single event on `primary`; it does not change or delete
  events. The Google OAuth consent configuration must allow this additional
  scope, and the Google Calendar API must be enabled.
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
- Calendar links use the canonical `https://glyph.rocks` origin, even when the
  sender opened an allowed compatibility domain. Public booking responses are
  no-store, no-referrer, and noindex. Never put tokens in logs or analytics.
- If Google consent is limited to configured test users or requires verification,
  only eligible accounts can complete the connection; code changes cannot remove
  that Google-side restriction.

## Verification

See the [booking regression audit](calendar-booking-regression-audit.md) for the
coverage map, corrected gaps and limits of the evidence.

Tests cover OAuth scope separation and callback state, authenticated owner-scoped
preference reads/writes, free/busy-only API requests, conflict filtering, DST
conversion, bounded suggestions, and insertion into a rich email draft and Gmail
compose fixtures. Bridge tests pin allowed paths, caller identity, same-origin
cookies and trusted Google consent URLs. Native-compose tests cover account
mismatch, draft/quote/attachment preservation, multiple windows, stale work,
tracking invalidation and unchanged Gmail Send. Booking tests cover no-side-effect
GETs, explicit confirmation, hashed guest identifiers, cross-site rejection,
stale/conflicting slots, concurrent and overlapping offers, single-use retries,
Google event reconciliation and signed-out page behavior. These tests do not
verify the deployed Google OAuth client, production database schema, or a real
user's Google consent.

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

After the OAuth consent screen is configured for the new scope, publish through
Replit's normal flow so the additive booking table reaches production. Download
the v0.7.2 ZIP, replace the unpacked extension files, then Reload the extension.
A web publish does not update installed browser code. Verify a fresh Calendar
search and a Gmail draft insertion after rollout; mocked checks do not establish
that Google Cloud configuration works in production. Publishing has not been
performed as part of this implementation.
Preview deliberately refuses to create recipient-bookable links because its
database is separate from the canonical `glyph.rocks` booking page.

Extension v0.7.2 shows the selected-time count beside **Insert booking links**.
At least one time must be checked. A failed request leaves the selected times
available for an explicit retry and displays its error; it never retries or sends
the email automatically. Changing the search, closing the picker or changing the
Gmail sender while a request is pending prevents the old response from editing
the draft. Creation of an offer alone does not create an event or send an invite.

The same effective schedule is used for suggestions and booking-link creation.
If no custom hours have been saved, the displayed default weekday hours in Pacific time
remain usable without a separate settings save. Each offer keeps the timezone
used to validate its slots; creating an offer does not create or overwrite a
custom-hours record. Calendar booking permission and fresh free/busy validation
are still required.
