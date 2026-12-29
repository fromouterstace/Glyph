# Change monitors

Operator notifications to Discord, sent as detailed cards. Workspace monitors
carry file, table and column names with sizes and counts. Never included: file
contents, row data, secrets, tokens, query strings or message content.

| Monitor | Watches | Webhook secret | Runs |
| --- | --- | --- | --- |
| Files | Every tracked or new, non-ignored project file | `DISCORD_GLYPH_ALERTS_WEBHOOK` | `monitors` workflow |
| Backend | `artifacts/api-server`, `lib`, and the development database | `DISCORD_GLYPH_BACKEND_WEBHOOK` | `monitors` workflow |
| Live database | Production table, column and row-count changes | `DISCORD_GLYPH_BACKEND_WEBHOOK` | Published API, after Publish |

Limits: these are notices, not an audit log. The workspace monitors run only
while the workspace is awake; they compare against the last reported state when
restarted, so intermediate edits are collapsed. The live monitor reads every
five minutes while a server instance runs, keeps no state across restarts, and
may post duplicates when several instances run. PostgreSQL row counters are
approximate and include rolled-back work. Schema changes that arrive with
Publish appear in the development monitor, not the live one.

## Published app notices

Sent only by the published API, at most one batch per channel per minute.

| Channel secret | Events |
| --- | --- |
| `DISCORD_GLYPH_SECURITY_WEBHOOK` | Server errors, rate limits, caller-added forwarding addresses, bursts of denied, unknown or tracked-link requests, tracking floods, denied administrator access |
| `DISCORD_GLYPH_LOGINS_WEBHOOK` | First time Glyph sees each signed-in session |
| `DISCORD_GLYPH_ALERTS_WEBHOOK` | Error logs and warnings that indicate lost data |
| `DISCORD_GLYPH_LOGS_WEBHOOK` | Info, warning and error log messages, and each request's status and sanitized route (health probes excluded) |

At the operator's request these cards name the full account (name, email, role),
full client IP address, network, user agent, user ID and a session ID prefix.
Log lines include their primitive fields. Treat the channels as holding personal
data: limit who can read them and set Discord retention accordingly. Cards are
not covered by the app's 30-day raw-address expiry.

A batch holds up to 100 distinct lines in at most five messages. Thresholds are
per server instance over ten minutes and reset on restart, and queued notices
can be lost if an instance stops. Failed sign-in attempts and ordinary browser
sign-outs happen at Clerk and are not visible here; only logouts from Settings
are reported. The separate web service that serves pages is not monitored.

## GitHub

A repository webhook on `fromouterstace/Glyph` sends every event to Discord's
GitHub endpoint for `DISCORD_GLYPH_GITHUB_WEBHOOK`. GitHub delivers these
itself, only for activity that reaches GitHub. Rotating that Discord webhook
requires updating the repository webhook.
