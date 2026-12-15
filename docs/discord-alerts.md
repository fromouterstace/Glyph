# Discord activity forwarding

## Scope and destination

Glyph can forward newly recorded email activity to the project-configured
Discord webhook in `DISCORD_GLYPH_CHANNEL_WEBHOOK`. The app owner explicitly
authorized forwarding for **all accounts**. This is an app-wide destination,
not an account-level opt-in; anyone who can read that Discord channel can
observe the signal type and recorded time for these events.

The webhook URL is a server-only secret. Glyph accepts HTTPS Discord webhook
URLs on `discord.com` or `discordapp.com` only. The browser never receives the
URL. Preview and non-production environments never post activity.

## Events and payload

Only new, non-automated `open`, `click` and `reply` events are eligible. The
message must be confirmed in Gmail Sent, remain unarchived, and the event must
be less than 24 hours old. Events recorded while a message is still sending or
uncertain wait for confirmation; failed or otherwise ineligible events are
suppressed. The system does not backfill activity that predates this forwarding
flow.

Posts contain only the event category, UTC recorded time and an interpretation
caveat. They do not include owner IDs, recipient addresses, subjects, message
content, tracked URLs, event IDs, pixel/link tokens, IP addresses or user-agent
strings. Pixel-load and tracked-link notifications are approximate requests,
not evidence that a person read or intentionally clicked an email. A matched
reply can come from any conversation participant.

## Delivery behavior

Event and outbox records commit together in PostgreSQL. A production worker
claims each event before posting, processes no more than 25 queued events per
batch and checks every 30 seconds while the API process runs. Queued items
become ineligible for delivery after 24 hours; outbox history remains stored.
Autoscale sleep, restarts and provider outages can delay delivery; this is not
an always-on or real-time guarantee.

An explicit Discord 429 rejection can retry at most three total submissions
using the provider's bounded `Retry-After` value. Other explicit rejections are
blocked. Network failures, timeouts, server errors and interrupted in-flight
posts are marked uncertain and never retried automatically because Discord may
have accepted them. Duplicate worker claims are prevented by the database row
and conditional state transition.

## Verification and deployment boundary

The mandatory isolated PostgreSQL integration suite mocks the webhook. It
verifies cross-account queueing, event eligibility, payload minimization,
concurrent worker calls, explicit rate-limit retries and no retry after
uncertain outcomes. It never contacts the live Discord webhook.

These checks do not prove that the published database schema includes the
outbox, the secret exists in the published environment, Discord accepts the
webhook, or a real event appears in the channel. Review the actual Publish
schema diff before publishing; verify live delivery separately with an
explicitly approved synthetic test if needed.
