# Companies and points of contact

Companies are shared with signed-in users and combine contact-derived business
domains with explicitly saved company profiles. `/companies/:domain` shows the
company summary and paginated contacts linking to their existing histories.

## Identity and accuracy

- A company appears automatically when an imported contact has a valid business
  domain. Grouping is derived at read time; there is no data-copy backfill.
- An authenticated user may also save a domain and display name directly, with
  zero contacts. This creates no contact, enrollment, email, monitoring opt-in or
  verified identity. Profiles persist independently of contact membership.
  Creation is same-origin and owner-bound, refuses duplicate-owner overwrites,
  rejects public mailbox domains, and allows at most 500 saved profiles per owner.
- Recognized shared-mailbox providers, such as Gmail, Outlook, Yahoo and Proton,
  are excluded, including their subdomains. The maintained provider list is not
  a universal classifier: an unfamiliar shared provider can still require a
  future classification update.
- Domains remain exact. Do not collapse subdomains, aliases, subsidiaries or
  unrelated domains into a parent company without explicit, separately designed
  ownership/identity rules.
- The domain is the default display name. A domain is not proof of a legal
  company name. Users may save their own name override.
- A default `https://domain` website is a **suggestion**, not verified ownership,
  availability or a completed site lookup. Users may replace it or clear the
  override to restore the suggestion.
- Social links are user-provided, not automatically discovered or independently
  verified. Supported profiles are LinkedIn, X, Facebook, Instagram and YouTube.
  They open the platform in a new tab, not an embedded live feed.

## Communication semantics

Last contact uses stored confirmed correspondence and recorded sent/reply
events involving a contact at that domain. Archived messages and unsent drafts
are excluded. Pixel loads and link requests never reset the communication clock.
Shared-thread correspondence is not proof of which person replied or read.
Unknown history is shown as unknown, never zero days.

This is not the user's complete Gmail history: it uses only messages already
stored in Glyph. New imports and synchronization become visible through polling.
Company views make no additional Gmail or website requests.

## Contact and company directory ordering

Both directories default to alphabetical order and support **Most recent touch**
and **Longest since touch**. Sorting and case-insensitive search apply to the
owner's matching records before the 50-row pagination, not only the visible
page. Contact search covers first/last name, email and domain; company search
covers the display name and domain. Escape SQL wildcard characters in search
input rather than interpreting them as a caller-provided pattern.

Recent sorts by descending last stored communication; longest-since-touch sorts
ascending. Unknown dates sort last in either mode, never as zero days. Stable
name/email/domain/ID tie-breakers prevent arbitrary page order. Search or sort
changes reset the directory offset. Preserve unrelated correspondence history
and never let tracking requests move the last-contact clock.

## Safety and persistence

Optional profile overrides live in `glyph_companies`, keyed by owner and domain.
Every list, detail, membership lookup and profile write derives the owner from
the authenticated session. An unowned/missing domain cannot be read or edited.
The company API is mounted behind the shared authentication and same-origin
write middleware.

Names are bounded; website/profile URLs require public HTTPS without credentials
or custom ports. Social hosts must match the selected platform, with one profile
per platform. The API validates these rules, and PostgreSQL additionally rejects
social-link entries without a supported platform and HTTPS URL on that
platform's own host. URL length and one-profile-per-platform remain API
validation; the database check does not verify company ownership or fetch URLs.
No user URL is fetched by the server. Links use new tabs and `noopener
noreferrer`. Clearing a profile field updates the retained company record;
there is no physical delete endpoint.

Schema review `0007` is additive and introduces only the profile table. It does
not change contacts, messages, tracking identities or engagement events.
Development applies the reviewed schema through the guarded development path;
production schema application remains exclusively Replit Publish. Review its
actual diff and production recovery prerequisites before publishing. Isolated
tests are not proof of a production backup restore.

## Regression checks

- Required unit inventory and critical-source coverage include domain/profile
  policy, known shared providers, unsafe links and platform validation.
- Required UI suites cover profile display, validation, edit/save/failure and
  preservation of edits during polling.
- Isolated PostgreSQL/HTTP service tests cover account separation, automatic
  grouping, membership, retained profile edits, constraints, pagination,
  communication dates and invalid input.
- Readiness requires the new table, columns and primary key.
- Smoke includes company documents, denied anonymous/spoofed reads and denied
  profile writes. It never edits a real profile or calls a customer social page.
- The standard 50/100/150/200 test-size budgets and release gates remain in force.

Passing these checks does not quantify a less-than-one-percent regression risk,
verify a company's identity, or establish production deployment success.
