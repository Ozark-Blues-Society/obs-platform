# Security review (backlog Q-3)

Reviewed on 2026-11-30, on `develop` at `7cd8ce6`, by session oc-wisp-me9c6jf (bead op-ajt). It
covers what Q-3 names (row level security, the Zeffy webhook, role checks, a dependency audit) and
the points earlier reviews left for it (notes on op-ajt). Findings are in the
[last table](#findings-and-where-they-went); [Repeating the checks](#repeating-the-checks) says how
to run them again.

## Data access: Supabase

The Data API serves only the `public` and `graphql_public` schemas. `public` holds 14 tables, and
every one has row level security on. Policy helpers live in `private`, which the API doesn't
serve.

| Table | Visitors (anon) | Signed-in members (authenticated), before row level security | Tests |
| --- | --- | --- | --- |
| `artist_listings` | read the directory's: what the artist wrote and the photo | read, with two more columns; add and change some | `artist_listings_test.sql`, `artist_directory_answers_test.sql` |
| `listings` | read live, unexpired | read; add and change some columns; delete | `listings_test.sql` |
| `listing_messages`, `listing_reminders` | — | — | `listing_messages_test.sql`, `listing_expiry_test.sql` |
| `mailerlite_subscribers`, `membership_emails` | — | — | `mailerlite_subscribers_test.sql`, `membership_emails_test.sql` |
| `member_files` | — | read, add, delete | `member_files_test.sql` |
| `newsletter_signups` | — | — | `newsletter_signups_test.sql` |
| `payments` | — | read; three review columns | `payments_test.sql` |
| `profiles` | — | read; name and phone | `profiles_test.sql` |
| `user_roles` | — | read, add, delete | `user_roles_test.sql` |
| `zeffy_events`, `zeffy_reconciliations` | — | — | `payments_test.sql`, `zeffy_reconciliations_test.sql` |
| `zeffy_level_mappings`, `..._changes` | — | read, add, change, delete; read | `zeffy_level_mappings_test.sql`, `zeffy_level_mapping_changes_test.sql` |

- The policies then narrow it: a member reads only their own profile, payments and roles;
  administrators and membership managers read every profile and payment; only administrators
  grant roles and edit the level mapping; editors manage members-only files; moderators decide
  listings. A table marked "—" has no policies: only the service role reaches it.
- Each table's test file pins its privileges and policies and shows that a member can't read or
  change another member's rows. `rls_baseline_test.sql` adds two guards from this review: test 6
  lists the tables in `public` (a new table fails until it's added there with its test file), and
  test 7 lists every privilege `anon` and `authenticated` hold there, columns and functions
  included (a missed revoke of Supabase's default grants fails). A probe table, an extra column
  grant and a new function made both fail, naming each extra privilege. Since 2026-12-26 test 8
  lists the service role's rights on each table too, which are only what the server code uses, and
  test 9 fails if a new table gives the API's roles any by default (op-nbj21).
- No function in `public` can be called by `anon` or `authenticated`: the daily jobs, the webhook,
  the classifieds messages, the newsletter box and listing renewal call them with the service role.
  The SECURITY DEFINER helpers in `private` (`has_role()` and the like) answer only about the
  caller, except `is_active_artist()`, which the Artist Directory's policies ask about each
  listing's member. The API doesn't serve `private`, so nobody can ask it themselves.
- Storage: buckets `member-files` and `listing-photos` are private. A member-file link is signed
  for 60 seconds after the route (`app/files/[id]/route.ts`) and the policies check the level; a
  listing photo is public only while its listing is, and only at the version a moderator saw. An
  artist's photo, in the same bucket, is visible to nobody but the artist: the site sends it to
  whoever can read the listing (`app/(site)/artists/[id]/photo/route.ts`). Nobody reviews it first
  (decision 0041), so an administrator hides the listing instead. Its small copy, stored beside it,
  follows the same rules. The service role adds that one (`saveSmallPhoto()` in
  `lib/artists/artist-listing-actions.ts`), because the bucket takes only photos' own names from
  members.
- Accepted: visitors can read every column of a live listing, `profile_id` included. It's the
  poster's account id, which the photo's path shows anyway (an artist listing's too, though its
  `profile_id` column stays closed to visitors and the Artist Directory never shows the path). A
  rejection's reason is cleared when the listing goes live again
  (`private.check_listing_change()`).

## The Zeffy webhook

`POST /api/zeffy/webhook` (`lib/zeffy/webhook.ts`, `webhook-signature.ts`) does what decision 0007
and Zeffy's spec snapshot ask: HMAC-SHA256 over `{t}.{raw body}` with `ZEFFY_WEBHOOK_SECRET`,
compared with `timingSafeEqual`; `t` within 5 minutes either way; one `t`, any number of `v1`;
256 KB at most; 503 while the secret isn't set. Eight mutants (no age check, future times allowed,
any signature accepted, `t` left out of the signed text, a second `t` allowed, a bad signature
ignored, no size check after reading, no secret means open) each failed the unit tests.

Idempotency: an event is stored by Zeffy's id (`zeffy_events` primary key, insert-or-ignore), a
payment by `zeffy_payment_id` (unique), and applying one takes a per-payment lock (PR #94); the
race tests in `payments_race_test.sql` and the retry in `e2e/zeffy-webhook.spec.ts` (same event id,
new signature: `duplicate: true`, nothing happens twice) cover it.

## Roles and server entry points

Every Server Function is a public endpoint, so each one checks for itself:

| Entry point | Who | How it's enforced |
| --- | --- | --- |
| `/admin/roles` and `grantRole`/`revokeRole` | administrators | page and action check the role; RLS on `user_roles`; a trigger keeps one administrator |
| `/admin/files` and its three actions | editors, administrators | page and actions; RLS and Storage policies |
| `/admin/digest` | editors, administrators | page; it reads posts as a visitor sees them |
| `/admin/classifieds` and approve/reject | moderators, administrators | page and actions; RLS; the poster's email is read with the service role after the check |
| `/admin/artists` and `setListingHidden` | administrators | page and action check the role; RLS on `artist_listings`, and a trigger that lets only administrators change `hidden_at` |
| `/admin/payments`, `reviewPayment`, the mapping actions | administrators, membership managers; the mapping: administrators | page and actions; RLS on `payments` and `zeffy_level_mappings` |
| `/admin/members`, a member's page, `GET /admin/members/export` and `recordPayment` | administrators, membership managers | page, route and action check the role (`seesMemberList`); RLS on `profiles` and `payments`; the export is never cached; the action records with the service role after the check, through functions only the service role can call |
| My Account, My listings, the profile, email and listing actions | the signed-in member | `requireUser()`; RLS; `renew_listing()` takes the session's id |
| `POST /api/cron/daily` | Netlify's scheduled function | `Authorization: Bearer CRON_SECRET`, compared in constant time; 503 while unset |
| `GET /api/zeffy/campaigns` | editors, administrators | checked on every request; takes only a page number, so it isn't a proxy |
| `GET /api/membership/status` | the signed-in member | their own row only; never cached |
| `GET /api/health` | anyone | `true` or `false` per service setting, never a value or a length; never cached |
| `refreshContent`, which an open page calls when an editor publishes | anyone | it takes only Sanity's cache tags, and all it does is make the site read that content again |
| `GET /api/draft-mode/enable` | holders of a Studio preview secret | Sanity checks the secret; only paths on this site |
| `GET /files/<id>` | members whose level allows it | session, level rules, RLS, then a 60-second signed link |
| `GET /artists/<id>/photo` | anyone while the listing is in the Artist Directory; otherwise its artist and administrators | RLS on `artist_listings`, read as the person asking on every request; then the service role fetches the photo that listing names, or its small copy, and nothing else; the answer doesn't say whose it is |
| Members-only posts and events | active members, some items for some levels only | `lib/members/access.ts` (`checkAccess`) on the viewer's own profile, applied by each loader; the content comes from the private dataset with the server-only token. Viewers at the same level share a read for a minute, and each answer is checked again for the viewer (`e2e/shared-content.spec.ts`). So a page made members-only while nobody has the site open can still be read for up to a minute (op-3ad.44) |
| The venue directory, booking contacts included | active members, at any level (decision 0041) | `lib/members/access.ts` (`checkMembership`, `activeLevel`) on the viewer's own profile, in `sanity/content/directory.ts`, and again in its queries; `e2e/venue-directory.spec.ts` proves a visitor and a lapsed member are sent nothing from it, and `e2e/events.spec.ts` that event pages, calendar files and the feed never carry a booking contact (PR #101) |

- `proxy.ts` sends visitors away from `/account` and `/admin` early, but it is not the check.
- **What hiding an artist's listing can't reach** (op-kbou4.36; the same goes when the artist opts out
  or the membership ends). The listing and its photo leave the site at once, because each request for
  either asks the database again. Nor can a copy of the photo stay behind in an image service, which
  would make one at any size for anyone, and keep it: `proxy.ts` lets those copy only the pictures
  built into the site, at Next.js's address and at Netlify's (`lib/site/resized-copies.ts`), and
  `netlify.toml` switches off a third address, which `proxy.ts` can't guard. What has already left the
  site is out of reach: a page still open in someone's browser, or brought back with its Back button;
  a photo someone saved; and a copy that a search engine or another website made while the listing was
  public.
- Server Functions refuse a request whose `Origin` isn't this site (Next.js), and the session
  cookies are `SameSite=Lax`: no cross-site request can act for a member.
- Redirect targets go through `safeNextPath()` (sign-in) and the draft-mode route's path check.
- Members-only content (decision 0001) comes from a private Sanity dataset with a server-only
  token; `browserToken` is off. `ZEFFY_API_KEY`, `SUPABASE_SECRET_KEY`, `CRON_SECRET`, the
  MailerLite and Resend keys and the Sanity token are read only through `lib/env/server.ts`
  (`server-only`). A build with a marker value in each server-only variable left none of them in
  the browser's files (`.next/static`).

## Sign-in and sessions

- Sign-ups are off (PR #92): accounts come only from server code, and every
  `auth.admin.createUser` call passes `email_confirm: true` (the payment store, the e2e helpers).
- **Fixed here:** the session cookies were readable by page scripts (`@supabase/ssr`'s default,
  for a browser client the site doesn't have). Both server clients now set `httpOnly`
  (`SESSION_COOKIE_OPTIONS` in `lib/supabase/config.ts`), checked by `e2e/auth.spec.ts`.
- **Fixed here:** asking for a sign-in link answered at once for an unknown address but only after
  the email went out for a member's, so the timing showed who is a member. It now takes at least
  2 seconds whatever happens (`SIGN_IN_LINK_MIN_MS`). Password sign-in still differs slightly
  (Supabase checks a password only for a real account); accepted, as rate limits slow guessing.
- **Fixed (op-3ad.1):** hosted Supabase rate-limits Auth by the caller's IP, and the caller is the
  site's server, so every member shared one set of limits (sign-in links: 30 per 5 minutes per
  address). A launch-day rush or a small script could lock everyone out of email sign-in, and a
  refused session refresh signs a member out. The sign-in calls and the proxy's session refresh
  now go through `createSessionAuth()` (`lib/supabase/auth.ts`): the secret key, plus the visitor's
  address in `Sb-Forwarded-For` (Supabase's fix). The address is Netlify's `context.ip`, never a
  header a visitor could send (Netlify's edge runtime removes `x-nf-client-connection-ip` from the
  proxy's requests). It hands out only Auth, so the secret key never makes a data request, which
  would skip RLS; data stays on the publishable key. Production must turn on IP address
  forwarding (runbook op-rla). Side effect: Supabase skips CAPTCHA for secret-key calls (the site
  has no CAPTCHA).
- Accepted, as documented in the README (Passwords): a password change doesn't ask for the
  current password (members who sign in by link may have none). Supabase ends the member's other
  sessions on a change.

## Public forms

- Classifieds messages (K-3): a trap field, a sealed page time, daily limits per sender, per
  network address and per listing. Fine as it is.
- The sign-in link form emails existing members only, at most once a minute per address.
- **Fixed (op-3ad.2):** the newsletter box had only a trap field, yet each address makes MailerLite
  email someone in the Society's name. It now has K-3's measures: the page's time sealed into its
  Server Function (3 seconds before a signup goes on), and daily limits per email address (1), per
  network address (5) and for the whole site (100), counted by hashes in `newsletter_signups`. A
  signup they stop gets the same answer as any other.

## In the browser

- **Fixed here:** no security headers were sent. `next.config.ts` now sends HSTS (a year),
  `nosniff`, a referrer policy and, everywhere except `/studio`, `frame-ancestors 'self'` with
  `X-Frame-Options: SAMEORIGIN`, so no other site can frame a sign-in or admin page; `X-Powered-By`
  is gone. They live there because Netlify adds none of them and its own header rules skip
  server-rendered pages; on a netlify.app address Netlify sends its own HSTS in place of ours, and
  files its CDN serves itself (`/_next/static/*`) get none. `e2e/security-headers.spec.ts` checks
  them.
- No `dangerouslySetInnerHTML` anywhere; editors' links pass `safeHref()` (http, https, mailto,
  tel and site paths only); listing text is shown as text.
- Accepted: no script Content Security Policy. A useful one needs a nonce per response, which would
  make every page dynamic under Cache Components (decision 0008); the points above keep script
  injection out instead.

## Repository, CI and secrets

- The history of every branch (358 commits) holds no real key: the one `sb_secret_` value was the
  Supabase CLI's well-known local key, since replaced by a made-up one. Only `.env.example` is
  tracked, and the files hold no personal email addresses.
- CI runs on `pull_request` (never `pull_request_target`), with read-only permissions and no
  secrets; actions are pinned to commit SHAs; the passed-tree shortcut ignores runs from forks.
- `lib/env` refuses a secret Supabase key in a public variable, a `whsec_` value as the Zeffy API
  key, and stand-in addresses that aren't on this machine.

## Dependencies

`pnpm audit` (2026-11-30, 1,376 packages): no critical, 4 high, 5 moderate. Eight are
denial-of-service bugs and one is a prototype pollution in `js-yaml`'s merge keys
(GHSA-mh29-5h37-fv8m), all in `js-yaml` 3.13.1 and `smol-toml` 1.5.2 (via `@vercel/frameworks`)
and in `minimatch` 10.2.6 (via `@oclif/core`), which only the Sanity command-line tool
(`@sanity/cli`, a dependency of `sanity`) uses, on the project's own files; none is in the site's
built files.
`sanity` 6.25.0 and `next-sanity` 13.5.1 are the latest releases, so there's no upgrade yet.
**Exception:** accepted until a Sanity release updates them; re-run `pnpm audit` after each Sanity
update and before launch. GitHub's Dependabot alerts are on for the repository.

## Findings and where they went

| # | Finding | Severity | Where it went |
| --- | --- | --- | --- |
| F1 | Session cookies readable by page scripts | Low | Fixed here |
| F2 | No security headers: framing, HSTS | Medium | Fixed here |
| F3 | Sign-in link timing shows who is a member | Low | Fixed here |
| F4 | Nothing stops a new table or grant without tests | Low | Fixed here: tests 6 and 7 |
| F5 | Auth rate limits shared by every member | Medium | Fixed by op-3ad.1; production setting on runbook op-rla |
| F6 | Newsletter box can be scripted | Medium once switched on | Fixed by op-3ad.2 |
| F7 | Advisories in the Sanity CLI's dependencies | Low | Exception above |

Production settings for the [launch runbook](launch/launch-runbook.md) (op-rla), section 5.2 and
its smoke tests: IP address forwarding (with op-3ad.1), leaked password protection, `pg_graphql`
off if unused, the headers on the live site, a long random `CRON_SECRET`, and `pnpm audit` before
launch.

## Repeating the checks

- `pnpm test:db`: every table's tests plus the two guards; `pnpm test:e2e` for the cookies,
  headers and webhook.
- What visitors and members can reach: the query in test 7 of `rls_baseline_test.sql`, run with
  `psql` on the local stack.
- Secrets in the browser: build with a marker value in each server-only variable (stand-in
  addresses for Zeffy and MailerLite, so nothing leaves the machine), then
  `grep -rl <marker> .next/static` finds nothing.
- `pnpm audit`.
