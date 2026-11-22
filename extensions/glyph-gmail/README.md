# Glyph for Gmail — developer build

Maintainers: follow [Glyph's product and safety canon](../../docs/glyph-canon.md)
when changing permissions, the app-origin bridge, tracking, or release behavior.
See the [security remediation roadmap](../../docs/security-remediation-roadmap.md)
for current workspace/release status and the [2026-11-05 security audit](../../docs/security-audit-2026-11-05.md)
for its historical assessment.

1. Extract the downloaded archive.
2. Open `chrome://extensions` or `edge://extensions`, enable Developer mode, select **Load unpacked**, and choose the extracted `glyph-extension` folder.
3. Pin Glyph. The popup is fixed to `https://glyph.rocks`; click Connect and approve only that origin. Preview addresses, other hosts and lookalike domains are not supported.
4. Sign in on the Glyph connection tab at `https://glyph.rocks` with the verified email matching your own Gmail mailbox, then connect that Gmail account on the page. Keep that tab open (background is fine). The extension uses that tab's existing session; it never stores your Gmail password or OAuth tokens.
5. Reload Gmail. In a rich-text compose with up to 100 To, Cc and Bcc recipients, click **Add glyph**, then send using Gmail's normal Send or Ctrl/Cmd+Enter. Glyph does not intercept Send or split your message into separate sends. Finish entering recipient chips first and remove duplicate addresses across roles.
6. Add Glyph once per draft. Body edits keep the existing pixel attached and automatically refresh the saved copy and tracked links after a short pause. Wait for **Glyph ready** to include newly added links; Gmail Send is never blocked. A failed refresh leaves existing tracking attached and reports that edited links are not updated. Recipient, sender, subject or tracking-option changes still remove tracking for explicit re-confirmation. Remove glyph restores original links without discarding edits. Attachments and existing formatting are not replaced.
7. For Calendar sharing, click **Insert availability** in the Glyph row, approve Calendar access if needed, find open times, select up to five and click **Insert selected times**. To let recipients book, separately enable booking links and approve the additional Google permission. A recipient must choose a time, enter their name and email, and confirm before Glyph creates an event and sends the invitation. **Custom hours** opens your weekly schedule settings. Inserting availability never sends the Gmail message; existing tracking refreshes automatically.

Gmail DOM integration is experimental and supports desktop Chrome/Edge. Gmail can change its editor without warning. Some inline replies and alternate compose layouts may not expose the control; use a full compose window. Plain-text mode cannot carry a tracking pixel.

## Supported deployment and permissions

Each Glyph user authorizes their own Gmail account matching a verified email on
their Glyph account. Optional Calendar consent adds only primary-calendar
free/busy access to that owner's encrypted server-side grant. Booking links
require additional explicit `calendar.events.owned` consent, which Google
describes as create/change/delete access to owned calendars; Glyph uses it only
to create a primary-calendar meeting after recipient confirmation. The Gmail compose
From account must match. The extension never grants access to a workspace-wide
Gmail or Calendar connector, and stores neither OAuth tokens nor session cookies.
Send-as aliases and mailbox switching are not supported.

Use a root-mounted Glyph app and API on the same stable HTTPS origin, with working Clerk sign-in and the connected Gmail mailbox. Set the dashboard tracking origin to that same durable origin (or leave blank to use the connection origin). Do not point production tracking at a temporary preview. No publishing is performed by installing the extension.

Required Gmail host access reads compose recipients, subject, text and links only when preparing tracking and adds the controls/pixel/link replacements. Optional HTTPS access is requested only for the fixed `https://glyph.rocks` origin; the manifest does not grant arbitrary HTTPS hosts or blanket website access. Scripting runs the isolated same-origin bridge on your open Glyph tab. Storage saves origin/preferences and notification state; alarms and notifications support browser engagement alerts. Neither OAuth tokens nor session cookies are stored in the extension.

Tracking controls and attribution caveats are visible in each supported compose before you click Add glyph. If a draft changes, tracking is removed without cancelling Gmail Send. Inspect the “Glyph ready” status before sending. Gmail keyboard shortcuts and Undo Send remain Gmail's responsibility.

The helper tab must remain open and signed in for new tracking preparation and extension notifications. The server continues to receive existing pixel/link requests even when all tabs are closed. Browser alarms poll approximately every 30 seconds, and throttling/offline periods may delay alerts.

A prepared draft is not a sent email. Glyph verifies a unique marker in Gmail Sent before counting it as sent or recording engagement. It examines the most recent 25 sent emails from the past seven days; sync promptly after sending. Gmail Undo Send is respected because no send is assumed from a button click.

Reply detection uses standard `In-Reply-To` / `References` headers and the original To, Cc and Bcc participants' actual addresses. Replies may come from Gmail, Outlook, Yahoo, iCloud, or custom-domain email. The connected **sender** mailbox remains Gmail. Matching does not depend on Gmail conversation IDs or subject lines, and no open is inferred from a reply. Automatic responses, sender followups and delivery reports are excluded. Missing reference headers or a reply from a different sender address may prevent matching.

One shared Gmail message contains one glyph and one set of tracked links. Its pixel loads and tracked-link requests are aggregate signals: they cannot reliably identify which recipient acted. Replies from any original participant attach to the same tracked message. Recipient roles are saved in PostgreSQL; Bcc addresses remain private to the sender's owned message detail and are not embedded in public tracking URLs or activity events. The sender's Gmail Sent copy must match the prepared recipient roles, including Bcc, before the message is confirmed. Gmail's normal single Send and threading behavior are preserved.

Sync inspects headers of the most recent 100 received messages in the past 30 days. It reports partial scans and errors explicitly. It does not download reply bodies or attachments or mark Gmail messages as read.

Direct sender compose-image loads are ignored while pending. Image proxies can still prefetch/cache pixels, and a sender viewing a sent copy can cause a pixel-load signal. Very early image loads during confirmation may be missed. Link scanners and forwarded mail can distort tracked-link counts. These are not guaranteed read receipts or proof of recipient identity.

Use https://glyph.rocks for the extension connection and sign in there. Then click Connect Gmail and authorize the same mailbox; signing in to Glyph is not Gmail authorization. A preview or arbitrary custom origin is not trusted. The manifest requests Gmail access and separately grants only this fixed production origin. Supporting another origin requires a reviewed extension release that changes the trust policy, manifest permission, version and regression tests together.

## Updating from an earlier extension

Version v0.7.3 keeps tracking enabled across body edits and automatically refreshes
copy and links without another Add glyph click. It also retains v0.7.2's serialized connection changes with browser startup/update recovery.
Temporary bridge-registration failures no longer erase a trusted app connection.
Old status checks cannot overwrite the result of a newer Connect action. The
popup distinguishes **Not connected yet** from a saved connection needing
attention, and keeps permission denial retryable. No part of this recovery
bypasses browser host permission, app sign-in or Gmail authorization.

Replace the files in the original unpacked extension folder with the v0.7.3 package, click Reload in `chrome://extensions` or `edge://extensions`, then reconnect to https://glyph.rocks and approve host access. On update, the extension unregisters the previous dynamic bridge and removes saved untrusted host permissions and connection state, including the previous glyph-mail.replit.app connection. Existing tracking tokens and emails are not changed. Publishing the web app alone does not update an installed extension.

Tracking controls use a separate compact row above Gmail's Send controls in composes
and inline replies, outside the editable message and narrow Send button wrappers.
Explanatory text is collapsed
under Info. Unknown layouts fall back below the compose, never inside the draft;
the toolbar re-anchors when Gmail mounts or replaces Send controls.

While connection status is loading, tracking is disabled. A missing connection
changes the action to Connect Glyph, which rechecks status and opens the
extension-owned setup page if needed. Enrollment still requires an explicit
click and host permission approval there. Setup never sends or modifies a draft.

Chrome invalidates old content-script runtimes when an extension is replaced,
reloaded, disabled or removed. The extension reinjects its current messaging,
Calendar picker, compose script and stylesheet into already-open Gmail tabs on install/update,
browser startup and explicit reconnect. It does not reload or navigate Gmail.
Updated compose scripts retire their old listeners/observers through a DOM
handoff, restore only generated tracking, notify Gmail of the draft edit, and
leave one new toolbar. Re-add the glyph before sending after a handoff.

Versions before v0.5.1 do not understand that handoff. If their toolbar survives
in a separate invalidated world, the new script disables its tracking control
and asks for one manual Gmail reload after the draft is saved. It never guesses
the old script's original URLs or rewrites the draft to force recovery. Disabled
or removed extensions cannot repair themselves; re-enable/reinstall first.
Closing or restricted tabs that reject injection keep the manual-reload fallback.
