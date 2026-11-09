# External Preview security verification

## Scope

On 2026-11-09 UTC, non-destructive requests targeted the current public HTTPS
Preview URL from the separate execution environment, not localhost. No signed-in
session, real tracking token, account mutation or email send was used.

The latest dependency, static-code and privacy scans reported no findings on the
unchanged workspace. A separate full Agent security scan was requested but was
queued behind the project concurrency limit at the time of this report. Its
completion and findings are **not established by this document**.

## External observations

| Probe                                                         | Result                                                  |
| ------------------------------------------------------------- | ------------------------------------------------------- |
| Public health and database readiness                          | 200 JSON                                                |
| Anonymous message, settings, contact and System summary reads | 401 JSON                                                |
| Caller-selected owner query parameter                         | 401 JSON                                                |
| Invalid bearer, identity headers, and their combination       | 401 JSON                                                |
| Untrusted/null browser Origin on private settings             | 401; no CORS origin or credential allowance             |
| Spoofed forwarding host/protocol on private settings          | 401                                                     |
| Script marker in a page query                                 | Not reflected into returned HTML                        |
| `.env`, Git configuration and encoded traversal paths         | 200 HTML application shell, not requested file contents |
| `/package.json`                                               | 200 package metadata: informational Preview exposure    |

No recognizable credentials were detected in the checked response bodies. The
package response had dependency/script metadata and no credential-named top-level
fields. Neither observation proves arbitrary secret values are absent.

## Preview is not the production web server

Preview runs Vite, whereas published HTML uses the production web service.
Production acceptance requires 404 for sensitive file paths. A 200 Preview shell
is not evidence that the named file was exposed, and published path protection
does not prove Preview has the same policy.

Preview package metadata remains externally retrievable. No Preview routing
change was made during these probes. Any hardening must preserve required Vite
assets, module loading, HMR, authentication and the Replit Preview iframe, with
existing-file and GET/HEAD negative controls.

This pass did not test authenticated cross-owner access, stored XSS, password
attacks, resource exhaustion or every endpoint. It is bounded external evidence,
not a backdoor-free certification or a completed full Agent scan.
