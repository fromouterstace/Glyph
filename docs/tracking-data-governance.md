# Tracking data governance

How Glyph handles technical data on opens and clicks. This describes controls;
it does not establish GDPR, CCPA or any other legal compliance.

## What is stored

| Data | Form | Lifetime |
| --- | --- | --- |
| IP address, user agent | AES-256-GCM, key derived from `SESSION_SECRET` | Owner's retention setting, default 30 days |
| Keyed address match value | HMAC, per owner | Same as the address |
| ASN, network name and type, flags, seconds since send | Plain, owner-scoped | Until contact erasure |
| Classification, confidence, reasons, rule version | Plain | Retained with the event |
| Views of raw values, settings changes, opt-outs, erasures | Access log | Retained |

Expired values are cleared in place by an hourly sweep while the API runs, and
are never decrypted after expiry even if the sweep is late. Events are not
physically deleted, following
[database deletion protection](database-deletion-protection.md). Database
backups keep earlier values for the platform's recovery window. Changing
`SESSION_SECRET` makes stored raw values unreadable.

No other retention period is defined for derived network data or verdicts.
Decide one before relying on this for a storage-limitation commitment.

## Access and controls

- Reports and details are limited to the message owner.
- Raw values additionally require the administrator role; each view is logged.
- An opted-out recipient stops open and click recording for every message that
  includes them, including shared messages. Replies are still recorded.
- Contact erasure clears raw and network fields on messages that include the
  address. Event counts and verdicts remain, so it may not satisfy every
  erasure request.

## Discord copies

Open, click and reply cards in Discord include recipients, subject and, where
stored and unexpired, the IP address and device, for every account. Retention,
contact erasure and view logging do not reach those copies.

## Classification limits

Network lookup uses the public-domain [IPtoASN](https://iptoasn.com/) table,
downloaded at build time and read locally. No address is sent elsewhere. It does
not distinguish residential from corporate networks. An image proxy or privacy
relay hides the recipient and may or may not reflect a person opening a message.
The sender viewing their own sent message through Gmail's image proxy looks like
a recipient. Rules live in
`artifacts/api-server/src/lib/tracking-rules.ts`; raise the version when
changing them. Events without a verdict for the current version are reported as
unclassified.

## Before relying on this with real recipients

The operator, not this software, must decide: a lawful basis or consent for
pixel and link tracking (ePrivacy and PECR rules may require consent); a privacy
notice naming the data above and its retention; how access, deletion and
opt-out requests are handled; whether CCPA/CPRA "sharing" or "sensitive
information" duties apply; and international transfer and processor terms.
