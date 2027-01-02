# Ozark Blues Society platform

The Ozark Blues Society's new website, membership and email platform: Next.js (App Router) with
TypeScript and Tailwind, plus Sanity, Supabase, Zeffy (decision 0007), Resend and MailerLite as the
backlog adds them.

- What we're building: [`docs/spec/scope.md`](docs/spec/scope.md),
  [`docs/spec/architecture.md`](docs/spec/architecture.md), [`docs/backlog.md`](docs/backlog.md)
- How we work (branches, pull requests, definition of done): [`CLAUDE.md`](CLAUDE.md)
- What the security review checked, what it found and how to repeat it:
  [`docs/security-review.md`](docs/security-review.md)
- What the performance pass measured, what it changed and how to repeat it:
  [`docs/performance.md`](docs/performance.md)
- How the site goes live, step by step (production settings, DNS, the Zeffy live check, rollback):
  [`docs/launch/launch-runbook.md`](docs/launch/launch-runbook.md)

## Prerequisites

- **Node.js 24** (see `.nvmrc`; `nvm use` picks it up).
- **pnpm 12**, the version pinned in `package.json` (`packageManager`). Run `corepack enable` once,
  or install pnpm yourself.
- For the local database, **Docker** and the **Supabase CLI 3.x** (`supabase --version`; this repo
  was set up with 3.4). See [Local Supabase](#local-supabase).
- For end-to-end tests, a Playwright browser. Install it once with
  `pnpm exec playwright install --with-deps chromium` (drop `--with-deps` if your system libraries
  are already in place).

## Setup

```bash
git clone https://github.com/Ozark-Blues-Society/obs-platform.git
cd obs-platform
pnpm install
cp .env.example .env.local   # local Supabase and Sanity settings; .env.local is git-ignored
pnpm dev
```

Then open <http://localhost:3000>. Signing in needs the local Supabase stack running (see
[Local Supabase](#local-supabase)); the public pages work without it. `.env.local` holds the
environment variables (see [Environment variables](#environment-variables)). Never commit secrets.

## Environment variables

`.env.example` lists every variable the app reads, each with a one-line note, set to values that
work with the local stack. Copy it to `.env.local`, which git ignores (as it does every `.env*`
file except `.env.example`), then fill in what you need:

- `SUPABASE_SECRET_KEY`: the local stack's secret key, which `supabase status` prints as
  `SECRET_KEY`. The daily jobs, the classifieds (posters' names, and messages to posters), the
  emails to posters and the newsletter box's limits need it. Sign-in uses it when it's set (see
  **Rate limits per visitor** under [Sign-in](#sign-in-supabase-auth)) and works without it.
- The Sanity variables, once the Society's Sanity project exists (see
  [Connecting a Sanity project](#connecting-a-sanity-project)).
- `CRON_SECRET`, to run the daily jobs by hand (see [Daily jobs](#daily-jobs)).

Leave the rest as they are. An empty value means unset, and each feature stays off until its
variables are set: without the two Supabase variables the site runs without sign-in, without
`RESEND_API_KEY` emails go to Mailpit, and so on.

**Checked when the app builds or starts.** `lib/env/` checks every variable with zod, and
`next build`, `next dev` and `next start` run the check first (`next.config.ts`). A value that is
set but wrong, or half of a pair (`NEXT_PUBLIC_SUPABASE_URL` without
`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, or the other way round), stops them at once with a list of
the variables to fix. Code that needs a variable that isn't set names it when it runs, as in
"SITE_URL isn't set: links in emails need the site's address". Messages name variables, never
their values, since some values are secrets.

**Public and server-only.** Next.js writes the value of every variable named `NEXT_PUBLIC_` into
the JavaScript it sends to every visitor's browser, so those must never hold a secret. The app
reads them with `publicEnv()` (`lib/env/public.ts`), which works anywhere. The others are
server-only, and the secrets are among them: the app reads them with `serverEnv()`
(`lib/env/server.ts`), which imports `server-only`, so importing it into browser code fails the
build. The check also refuses a Supabase secret key in `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and
ESLint stops app code from reading `process.env` itself (code outside the app, such as scripts,
passes `process.env` to `lib/env/schema.ts`).

| Variable                               | Kind        | What it's for                                         |
| -------------------------------------- | ----------- | ----------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`             | Public      | Supabase's address: sign-in, member data and files    |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Public      | Supabase's publishable key (set both, or neither)     |
| `SUPABASE_SECRET_KEY`                  | Secret      | The service role (jobs, emails); sign-in rate limits  |
| `NEXT_PUBLIC_SANITY_PROJECT_ID`        | Public      | The Sanity project (a placeholder until there is one) |
| `NEXT_PUBLIC_SANITY_DATASET`           | Public      | The Sanity dataset: `development` unless set          |
| `SANITY_API_READ_TOKEN`                | Secret      | Reads the private datasets (decision 0001)            |
| `SANITY_API_WRITE_TOKEN`               | Secret      | Saves members' gigs as drafts (decision 0003)         |
| `SANITY_API_HOST_STAND_IN`             | Server-only | End-to-end tests only: the stand-in for Sanity's API  |
| `SITE_URL`                             | Server-only | The site's address: emails, sitemap, share previews   |
| `ALLOW_SEARCH_ENGINES`                 | Server-only | `true` from launch day: production lets them in       |
| `SHOW_BLOG`                            | Server-only | `true` shows the blog; it's hidden otherwise (0041)   |
| `EMAIL_FROM`                           | Server-only | The address every email is sent from (decision 0005)  |
| `RESEND_API_KEY`                       | Secret      | Sends email through Resend; without it, Mailpit       |
| `MAILPIT_URL`                          | Server-only | The local stack's mail catcher (local addresses only) |
| `CRON_SECRET`                          | Secret      | Turns on the daily jobs (decision 0006)               |
| `MAILERLITE_API_KEY`                   | Secret      | Turns on MailerLite: group sync, signup, switches     |
| `MAILERLITE_API_URL_STAND_IN`          | Server-only | End-to-end tests only: the stand-in for MailerLite    |
| `ZEFFY_API_KEY`                        | Secret      | Zeffy's API (decision 0007); never locally or in CI   |
| `ZEFFY_WEBHOOK_SECRET`                 | Secret      | Checks Zeffy's webhook signatures (`whsec_...`)       |
| `ZEFFY_API_URL_STAND_IN`               | Server-only | End-to-end tests only: the stand-in for Zeffy's API   |

Secrets are server-only. In CI, every variable is a test or made-up value (see
[Continuous integration](#continuous-integration)). Production's are set in the hosting
provider's settings by a human ([`docs/HUMAN_GATES.md`](docs/HUMAN_GATES.md), Production), and a
production build stops at once if one is wrong.

**Adding a variable:** add it to `PUBLIC_VARS` or `SERVER_VARS` in `lib/env/schema.ts`, with a
check if its form is known, to `.env.example` with a one-line note, and to the table above. A
public one also goes in the list in `lib/env/public.ts`: Next.js only builds in a public variable
that is written out in full. `lib/env/env-example.test.ts` fails until `.env.example` matches the
schema and leaves every secret empty.

## Local Supabase

Auth, Postgres and file storage run locally in Docker through the Supabase CLI. Development only
uses this local stack: creating hosted Supabase projects is a human gate
([`docs/HUMAN_GATES.md`](docs/HUMAN_GATES.md)).

```bash
supabase start      # start the stack; a fresh one also applies the migrations and seed
supabase db reset   # rebuild the database: supabase/migrations/, then supabase/seed.sql
pnpm test:db        # pgTAP tests in supabase/tests/ (runs `supabase test db`)
supabase stop       # stop the stack; the data is kept until the next reset
```

`supabase start` and `supabase status` print the local URLs and API keys. The keys are the same
well-known demo keys on every machine and only work against the local stack. `.env.example` holds
the two the app uses.

| Service                                             | Local address                                             |
| --------------------------------------------------- | --------------------------------------------------------- |
| API (REST, Auth, Storage)                           | <http://127.0.0.1:54321>                                  |
| Postgres                                            | `postgresql://postgres:postgres@127.0.0.1:54322/postgres` |
| Studio (database admin)                             | <http://127.0.0.1:54323>                                  |
| Mailpit (catches Auth emails such as sign-in links) | <http://127.0.0.1:54324>                                  |

The ports are fixed, so a machine runs one stack (project id `obs-platform`), and
`supabase db reset` resets it for everyone using it.

### Keep the stack off the network

Unless told otherwise, Docker publishes container ports on every network interface, so other
machines on your network can reach Postgres (as superuser, password `postgres`) and Studio (no
sign-in). To publish them on `127.0.0.1` only, put this in Docker's `daemon.json`
(`~/.config/docker/daemon.json` for rootless Docker, `/etc/docker/daemon.json` otherwise; Docker
Desktop edits it under Settings → Docker Engine):

```json
{
  "ip": "127.0.0.1",
  "default-network-opts": {
    "bridge": { "com.docker.network.bridge.host_binding_ipv4": "127.0.0.1" }
  }
}
```

Then run `supabase stop`, restart Docker (that stops every container) and run `supabase start`.
`ip` covers Docker's default network and `default-network-opts` covers networks created after the
restart, including the one `supabase start` creates. An existing network keeps its old setting
until `supabase stop` removes it. On Linux, `ss -ltn | grep ':543'` should then list only
`127.0.0.1`. The factory server is set up this way.

### Migrations and database tests

- `supabase migration new <name>` creates a migration in `supabase/migrations/`.
- Functions that policies or triggers call go in the `private` schema, which the Data API doesn't
  expose. A SECURITY DEFINER function in `public` could be called by anyone at
  `/rest/v1/rpc/<name>`, and it would skip row level security.
- Every new table needs row level security, policies and pgTAP tests (see `CLAUDE.md`). Tests go in
  `supabase/tests/` as `<name>_test.sql`; `supabase test new <name>` writes a template.
- **Grant every right in the migration that makes the table or function.** Supabase used to let the
  API's roles (`anon`, `authenticated`, and `service_role` for server code) use every new one in
  `public`. In a project made since May 30, 2026 it doesn't. `service_role` skips row level
  security, but not grants, and the functions it calls in `public` need them too, for every table
  they touch. A missing grant fails with `permission denied for table …`. The local stack and CI
  work the same way, so a test meets it before production does (op-nbj21):
  `auto_expose_new_tables` is off in `supabase/config.jsonc`, and
  `supabase/migrations/20261226190000_service_role_grants.sql` does the same for a database made
  before that. Grant only what the code uses, by column where that's enough, and add it to the
  lists in `rls_baseline_test.sql`, which pin what each role may do.
- **A new function starts open, so revoke it first.** Postgres lets everyone run a new function,
  visitors included, whatever Supabase's defaults are. So its migration runs
  `revoke all on function … from public, anon, authenticated` (`public` there means everyone, not
  the schema) before it grants the role that calls it. `rls_baseline_test.sql` fails if a function
  in the `public` schema is left open.
- `supabase/tests/rls_baseline_test.sql` fails if any table in `public` has row level security
  off, any view there bypasses it (no `security_invoker`), or `public` holds a materialized view,
  a foreign table, or a function other than a trigger function (the API can't call those) that is
  SECURITY DEFINER or switches role in its SET clause (`set role = 'service_role'`). Materialized
  views and foreign tables can't have row level security, so keep them in a schema the API doesn't
  expose. Put a SECURITY DEFINER function in `private`, or make it SECURITY INVOKER: revoking
  EXECUTE doesn't count, because a later grant can undo it. A role switch runs the call as that
  role, and `service_role` skips row level security: drop the setting, or move the
  function to `private`. Don't switch role in a function body either (`set local role` or
  `set_config('role', ...)`): the test reads only the SET clause, and no check could catch every
  such switch (dynamic SQL gets past a source search), so reviewers read function bodies by hand.

### Fixtures and seed data

Synthetic data lives in `scripts/fixtures/`. Real member data never goes in the repo.

- `members.mts`: 40 members across the three levels and three statuses (active, expiring,
  lapsed), including the staff roles below.
- `listings.mts`: classifieds in every category and status.
- `artist-listings.mts`: Artist members' listings for the [Artist Directory](#artist-listings):
  three that are in it, and three kept out, by an opt-out, an administrator and an ended membership.
- `events.mts`: events and venues. They live in Sanity: `pnpm fixtures:sanity` loads them into the
  development dataset (see [Loading the fixtures into Sanity](#loading-the-fixtures-into-sanity)).
- `venue-directors.mts`: the venue directors. `grace.holloway@example.com` (Individual, active)
  directs The Riverside Tap (`fixture-venue-riverside-tap` in `events.mts`), linked by the fixture
  administrator (see [Venue directors](#venue-directors)).

`supabase/seed.sql` is generated from the fixtures by `pnpm fixtures:generate`, and `pnpm test`
fails if it's out of date. The seed loads only tables that exist: the members' sign-ins, their
profiles, the staff roles, the venue directors, the Zeffy level mapping (from
`lib/zeffy/level-mapping.ts`, see [Zeffy (payments)](#zeffy-payments)), the artist listings and the
classifieds listings.

Every fixture member can sign in locally with their address (for example
`avery.collins@example.com`) and the password `obs-local-dev`. These four have staff roles (see
[Member profiles and staff roles](#member-profiles-and-staff-roles)):

| Role               | Fixture member              |
| ------------------ | --------------------------- |
| Administrator      | `avery.collins@example.com` |
| Membership Manager | `jordan.ellis@example.com`  |
| Editor             | `morgan.hale@example.com`   |
| Moderator          | `dale.ramsey@example.com`   |

## Sign-in (Supabase Auth)

Members sign in at `/sign-in`, with a link sent by email or with a password, and sign out from
`/account`. `/account` is members-only (a placeholder until M-8 builds My Account).
Nobody can make an account by signing in or through Supabase Auth's API: sign-in links never create
accounts, and sign-ups are off (see **No sign-ups** below). People become members by joining.

Locally, every email Auth sends lands in Mailpit at <http://127.0.0.1:54324>; nothing leaves the
machine. Ask for a link for a fixture member (see the table above), open the email in Mailpit,
follow its link and press **Finish signing in**. Or sign in with the fixture password
`obs-local-dev`.

How it fits together:

- **The sign-in email** is `supabase/templates/magic-link.html`, registered in
  `supabase/config.jsonc` (`auth.email.template.magic_link`). Its link goes to
  `{site_url}/auth/confirm` with a one-time token hash. That page
  (`app/(site)/auth/confirm/page.tsx`) has a **Finish signing in** button, which sends the token
  hash to `confirmSignIn()` in `lib/auth/actions.ts`. It verifies the token hash on the server and
  starts the session, so a link opened on another device still works. After changing the template
  settings or `auth.site_url`, restart the stack (`supabase stop`, then `supabase start`); the
  data is kept.
- **Why the button:** some mail systems open the links in incoming email before the member does,
  to scan them: link scanners such as Microsoft Defender Safe Links, and some gateways and link
  previewers. If opening the link verified the token, the scan would use it up, and the member
  would be told the link had expired or was already used. Scanners load the page but don't press
  its button, so the link still works for the member. Don't make the page submit the form by
  itself: scanners that run scripts would then use the link up again. Supabase's
  [Auth email templates guide](https://supabase.com/docs/guides/auth/auth-email-templates#email-prefetching)
  describes the problem ("Email prefetching").
- **Sessions** live in cookies. `proxy.ts` (Next.js 16's name for middleware) refreshes an expired
  session on every request before the page renders, and sends visitors who open `/account` or an
  admin screen (`/admin`) to sign in first.
- **Server code** gets the member from `getCurrentUser()` or `requireUser()` in
  `lib/auth/user.ts`, and a Supabase client acting as the member from `createClient()` in
  `lib/supabase/server.ts`. Both read the request, so call them inside a `<Suspense>` boundary
  (Cache Components). The sign-in calls in `lib/auth/actions.ts` use `createAuth()` instead (see
  the next point). Check the member in every page, Server Function and Route Handler that needs
  one; the proxy's redirect is a convenience, not the security check.
- **Rate limits per visitor.** Hosted Supabase Auth limits requests per network address (sign-in
  links and finishing them: 30 each per 5 minutes; password sign-ins and session refreshes: 150
  together), and every Auth call comes from the site's server. So the sign-in calls and the
  proxy's session refresh get Supabase Auth from `createSessionAuth()` in `lib/supabase/auth.ts`,
  which uses `SUPABASE_SECRET_KEY` and sends the visitor's address in `Sb-Forwarded-For`, as
  Supabase's
  [rate limits guide](https://supabase.com/docs/guides/auth/rate-limits#ip-address-forwarding)
  says. Without it, a launch-day rush or one script would use up everyone's allowance, and a
  refused session refresh signs the member out. The address is the one Netlify gives the server
  function or the proxy's edge function (`Netlify.context.ip`), never a request header: Netlify
  takes `x-nf-client-connection-ip` off edge function requests, and a visitor can send any other.
  Locally and in CI there's no address, so no header, but the secret key is still used when set,
  so the end-to-end tests make the same calls as production. It returns Auth and nothing else:
  with no session, a table or file request made with the secret key would act as the service role
  and skip row level security, so data always goes through `createClient()` and the publishable
  key. One side effect: Supabase Auth skips its CAPTCHA check for secret-key calls, so turning on
  Supabase's CAPTCHA protection wouldn't cover the site's forms (the site has none).
- **No sign-ups.** `auth.enable_signup` is `false` in `supabase/config.jsonc`, so Supabase Auth
  refuses every request that would make an account (422 `signup_disabled`). That covers a sign-up
  with an address and a password. It also covers a link request for an address Auth doesn't know,
  when the request lets it make an account (the site's own requests don't:
  `shouldCreateUser: false`, which Auth answers with `otp_disabled`). Anonymous sign-ins are off as
  well. So a session proves its email address, which the email switches on My Account rely on.
  Server code makes accounts with the service role (`auth.admin.createUser`), which the setting
  doesn't affect. It has to make them confirmed (`email_confirm: true`). Auth answers a link request
  for an unconfirmed account by signing it up, which is now refused, so that member would be told
  "Sign-in isn't working right now". `e2e/sign-ups.spec.ts` checks all of this against the local
  stack. After changing the setting, restart the stack (`supabase stop`, then `supabase start`): the
  spec fails on a stack that still allows sign-ups.
- **Hosted projects:** turn off **Allow new users to sign up** (Authentication → Sign In /
  Providers, under User Signups) and leave **Allow anonymous sign-ins** off. Turn on **Confirm
  email** (`auth.email.enable_confirmations` locally): accounts made with `email_confirm: true` are
  confirmed either way, so nobody waits for a confirmation email, and Supabase Auth asks for both
  links of a change of address only while it's on (see
  [Changing the sign-in address](#changing-the-sign-in-address)). With it on, Supabase also counts
  every Auth email against the email rate limit (see **Sign-in emails through Resend**). Turn on **IP
  Address Forwarding** (Authentication → Rate Limits; new projects have it off), and set
  `SUPABASE_SECRET_KEY` to a secret key (`sb_secret_…`, Project Settings → API Keys: a legacy
  `service_role` key can't forward addresses), with Netlify's Functions scope, which edge functions
  such as the proxy need too.

### Passwords

Members set or change their password at `/account/password`, linked from My Account. Members who
join online or are imported start without one and sign in with email links until they set one. A
member who forgot their password signs in with an email link and sets a new one there; the sign-in
page says so under the password form. There's no separate reset email: the sign-in link already
proves the member owns the address.

- **The form** (`app/(site)/account/password/`) calls `setPassword()` in `lib/auth/actions.ts`. It checks
  the session again, then calls Supabase Auth's `updateUser({ password })` as the member. Supabase
  then ends the member's other sessions. A device that's already signed in keeps working until its
  access token runs out (at most an hour, `auth.jwt_expiry`), then has to sign in again.
- **The rules:** 8 to 72 characters, typed twice (`checkNewPassword()` in
  `lib/auth/password-state.ts`). Supabase Auth refuses passwords over 72 bytes, and ones shorter
  than `auth.minimum_password_length` in `supabase/config.jsonc`. A unit test keeps that setting
  equal to the form's minimum. Restart the stack after changing it.
- **Hosted projects:** set Minimum password length to 8 (Authentication → Sign In / Providers →
  Email). Leave Secure password change off. With it on, a member signed in for more than a day is
  told to sign out and in again before they can change their password. Leave Require current
  password when updating off as well: the form doesn't ask for the current password (members who
  sign in with email links may not have one to give). With it on, a member who signed in with their
  password is told to sign out and in again with an email link before they can change it.
- **End-to-end tests** that change a fixture member's password put it back afterwards with
  `restorePassword()` (`e2e/support/supabase-auth.ts`), because other tests and
  `supabase/tests/seed_test.sql` expect the fixture password.

### Changing the sign-in address

Members change the address they sign in with at `/account/email`, linked from My Account
(op-0vy.31). Supabase Auth's secure email change (`auth.email.double_confirm_changes` in
`supabase/config.jsonc`) emails a confirmation link to the current address and another to the new
one, and changes the address once both are used, within an hour (`auth.email.otp_expiry`). Until
then the member signs in with their current address. Locally both emails land in Mailpit.

- **The form** (`app/(site)/account/email/`) calls `requestEmailChange()` in `lib/auth/actions.ts`.
  It checks the session again and refuses the address the member already has, compared with
  `profiles.email`, which follows a change at once (the session's copy can be up to an hour old).
  Then it calls Supabase Auth's `updateUser({ email })` through `createAuth()`. An address another
  account has is refused (`email_exists`) and the form says so. The sign-in form never tells who has
  an account, but this form only answers signed-in members.
- **A recent sign-in:** asking needs a sign-in on that device within the last 10 minutes
  (`RECENT_SIGN_IN_MINUTES` in `lib/auth/email-change-state.ts`). The time comes from the session
  token's `amr` claim: Supabase Auth records each sign-in's time there, and a session refresh keeps
  it. Otherwise the page, and the form if it was left open, ask the member to sign in again
  (`/sign-in?next=/account/email`). So a device left signed in, or a copied session, can't start a
  change.
- **The emails** both come from `supabase/templates/email-change.html`
  (`auth.email.template.email_change`). Supabase sends the same template to both addresses, each
  with its own token, so it names both. Its link goes to `{site_url}/auth/confirm` with
  `type=email_change`. Restart the stack after changing the template.
- **Confirming:** for those links, `/auth/confirm` shows a **Confirm the change** button, which
  sends the token hash to `confirmEmailChange()`. The button is there for the same reason as on
  sign-in links: link scanners. Supabase Auth counts the first link. The second changes the address
  and starts a session for the member on that device. A used or expired link says so.
- **The old address is told** once the change is done: Supabase Auth sends it the email-changed
  security notification (`auth.email.notification.email_changed`,
  `supabase/templates/email-changed.html`), naming both addresses.
- **What follows the change:** the trigger that moves `profiles.email` also records the change in
  `email_address_changes` (the address before and after; only the service role can read it). After
  the second link, `followEmailChange()` (`lib/account/email-change.ts`) runs in `after()`. The
  MailerLite sync gives the member's subscriber the new address. The member's Zeffy contact moves
  from the old address, read from that record, to the new one: `moveZeffyContact()` in
  `lib/zeffy/contacts.ts` finds it with `GET /contacts?email=` and changes it with
  `PATCH /contacts/{id}`, because an upsert by address would make a second contact. Each does
  nothing while its service is off, and neither can fail the member's answer. A Zeffy payment
  that still comes under the old address (Zeffy's renewals may keep the address typed at the first
  checkout) makes no second account: it waits on the payment review list for the member (see
  [Zeffy](#zeffy-payments), the webhook).
- **A member who can no longer get email at their old address** can't use the first link. A
  technical volunteer can change the address with the service role, through Supabase Auth's admin
  API (`auth.admin.updateUserById(id, { email, email_confirm: true })`, from a script on their own
  machine). The trigger still moves `profiles.email` and records the change, and the nightly
  MailerLite sync picks it up. The Zeffy contact has to be changed in Zeffy
  ([`docs/volunteer-guide/zeffy-contacts.md`](docs/volunteer-guide/zeffy-contacts.md)).
- **Both links, only with Confirm email on.** Supabase Auth asks for both links only while email
  confirmations are on (`auth.email.enable_confirmations`, on in `supabase/config.jsonc`). With
  them off, either link alone changes the address, which the page and the emails don't say.
  After changing either setting, restart the stack (`supabase stop`, then `supabase start`).
- **Hosted projects:** leave **Secure email change** on and turn on **Confirm email**
  (Authentication → Sign In / Providers → Email), turn on the **Email address changed**
  notification, and paste both templates into the dashboard (see the next section).
- **End-to-end test:** `e2e/email-change.spec.ts` makes its own member, asks for the change, uses
  the link from each Mailpit email (the second on a device that isn't signed in), checks the
  profile, the record, the MailerLite stand-in and the old address's notification, then signs in
  with the new address.

### Sign-in emails through Resend

Hosted Supabase projects send Auth emails through Resend's SMTP server, because Supabase's
built-in sender is heavily rate-limited. The settings are in `supabase/config.jsonc` under
`auth.email.smtp`, switched off there so local email stays in Mailpit. For a hosted project, enter
them in the Supabase dashboard (Authentication → Emails → SMTP settings):

| Setting      | Value                                           |
| ------------ | ----------------------------------------------- |
| Host         | `smtp.resend.com`                               |
| Port         | `465`                                           |
| Username     | `resend`                                        |
| Password     | a Resend API key with sending access            |
| Sender email | `noreply@mail.<primary domain>` (decision 0005) |
| Sender name  | `Ozark Blues Society`                           |

The address is on the `mail.` subdomain chosen in
[decision 0005](docs/decisions/0005-resend-sending-subdomain.md). Resend accepts it only once that
domain is verified in Resend, after the records in the
[Resend DNS guide](docs/launch/resend-dns-records.md) are added (decision 0004). Until then the
sender has to be `onboarding@resend.dev`, which reaches test addresses only (see Test mode below).

Also on the hosted project: paste the subject and HTML of `supabase/templates/magic-link.html`
into the Magic link email template, and those of `supabase/templates/email-change.html` (subject
in `supabase/config.jsonc`, `auth.email.template.email_change`) into the Change email address
template. Turn on the Email address changed security notification and paste those of
`supabase/templates/email-changed.html` (`auth.email.notification.email_changed`) into it.
Set the site URL to the site's address, and set the email rate limit
(Authentication → Rate limits) high enough for a busy sign-in day. Past that limit, no
more sign-in emails go out that hour, but the form still says "Check your email" (so it never
shows who is a member). The server logs a warning each time:
`A sign-in link wasn't sent (Supabase email rate limit)`. Creating hosted projects and Resend
accounts, and production settings, are human gates ([`docs/HUMAN_GATES.md`](docs/HUMAN_GATES.md)).

Test mode: `onboarding@resend.dev` delivers only to Resend's test addresses (such as
`delivered@resend.dev`) and the Resend account's owner, so it can't reach real members. To try
Resend from your machine, put a test API key in `supabase/.env` as `RESEND_API_KEY=...`
(git-ignored), set `"enabled": true` under `auth.email.smtp` without committing it, restart the
stack, and request a link for a user whose address is `delivered@resend.dev` (add one in Studio).
Resend's dashboard shows the delivery. Switch it off and restart again afterwards. With SMTP on,
the stack also applies `auth.rate_limit.email_sent` (2 an hour in `supabase/config.jsonc`), so the
third link in an hour isn't sent, though the form still says it was. Raise the limit locally
without committing it, or wait. (With SMTP off, the CLI sets that limit to 360000, which is why
Mailpit never hits it.)

## Member profiles and staff roles

Each member has a row in `profiles`: name, address, phone, membership level, status, expiry date,
auto-renew. Staff roles are rows in `user_roles`: `admin`, `membership_manager`, `moderator` or
`editor`. The tables come from `supabase/migrations/20261126050904_profiles_and_roles.sql`, and
`supabase/tests/profiles_test.sql` tests who can read and change what. There are no households:
the board created no family memberships (board decisions §2).

| Who                                  | `profiles`                                                  | `user_roles`                        |
| ------------------------------------ | ----------------------------------------------------------- | ----------------------------------- |
| A visitor                            | nothing                                                     | nothing                             |
| A member, moderators and editors too | reads their own; changes their name and phone               | reads their own                     |
| An administrator                     | reads every profile; changes their name, phone              | reads, gives and removes every role |
| A membership manager                 | reads every profile; changes their name, phone              | reads their own                     |
| Server code using the service role   | reads every profile; changes the name, phone and membership | reads every role                    |

- **Signing up creates the profile.** A trigger on `auth.users` copies the address, plus
  `first_name` and `last_name` from the sign-up's user metadata (`options.data` in
  `supabase.auth.signUp`). Level, status and the dates stay empty until the first payment. When a
  member changes their address through Supabase Auth, the profile follows.
- **Members can't change their membership.** Level, status, `expires_at`, auto-renew and
  `joined_at` are written by server code with the service role (the Zeffy webhook, scheduled jobs,
  the importer). Nothing on the site writes the staff notes yet. Column privileges block a member's
  own update of all of these, whatever the policies say. Members can read their own staff notes.
- **Role checks** in policies call `private.has_role(...)`, in the `private` schema (see
  [Migrations and database tests](#migrations-and-database-tests)).
- **Giving and removing roles:** administrators do it on the Roles screen, `/admin/roles`
  (`app/admin/roles/`, with its Server Functions in `lib/admin/roles-actions.ts`; the
  administrators' how-to is [`docs/volunteer-guide/roles.md`](docs/volunteer-guide/roles.md)). It acts as the
  administrator: the policies in `supabase/migrations/20261126071148_roles_management.sql` let only
  administrators insert and delete `user_roles` rows, and nobody can update one.
  `supabase/tests/user_roles_test.sql` tests them. The local seed gives each role to a fixture
  member (see [Fixtures and seed data](#fixtures-and-seed-data)).
- **The members screen** (backlog A-1): `/admin/members` (`app/admin/members/`, reads in
  `lib/admin/members.ts`, rules in `lib/admin/members-state.ts`; steps for volunteers in
  [`docs/volunteer-guide/members.md`](docs/volunteer-guide/members.md)), for administrators and
  membership managers. It reads every profile as the staff member, so row level security applies:
  anyone else would get only their own row, and the page and its CSV export check the role first
  anyway. It shows the totals by level and status, and lists everyone with a search (name, email or
  phone, ignoring case and accents) and filters by status and level, all in the page's address
  (`?q=…&status=…&level=…`), which a plain GET form sends. The status is worked out from
  `expires_at` when the page opens, by the rule of `private.membership_status_at()`, so it doesn't
  wait for the daily job. **Export CSV** (`/admin/members/export`, same address query) downloads
  the members listed; cells a spreadsheet would run as a formula (a name or phone number starting
  with `=`, `+`, `-`, `@`, a tab or a carriage return) get a leading apostrophe, and the server logs
  who exported how many, by profile id. Each name opens the member's page
  (`/admin/members/<profile id>`, `app/admin/members/[id]/`, reads in
  `lib/admin/member-payments.ts`): their details and their payments, newest first, with whether
  Zeffy has each. Tests:
  `lib/admin/members-state.test.ts`, `app/admin/members/*.test.tsx`,
  `app/admin/members/export/route.test.ts` and `e2e/admin-members.spec.ts`.
- **Check and cash payments** (backlog A-1, [decision 0007](docs/decisions/0007-zeffy-payments.md),
  "Check/cash (A-1)"): the member's page records one (`recordPayment` in
  `lib/admin/member-payment-actions.ts`, the rules in `lib/zeffy/offline-payments.ts`). The Server
  Function checks the role, then works with the service role:
  - it records the payment at the level's yearly dues (`LEVEL_DUES`) and extends `expires_at` by
    M-5's rules (`membershipPeriodEnd`) in one transaction, `record_offline_payment`
    (`supabase/migrations/20261130073500_offline_payments.sql`), which compares `expires_at` with
    what the period was worked out from and keeps the form's request id, so a form sent twice
    records one payment. `auto_renew` stays as it was (it follows Zeffy payments only, in
    `apply_zeffy_payment` too), and no welcome email is due;
  - then it writes the payment to Zeffy: `POST /api/v1/payments` on the membership form, one ticket
    of the level's mapped rate, `cheque` or `cash`, the member's address and name, dated the day
    it was paid (noon Central), with `send_confirmation_email: true` (Zeffy's confirmation is the
    member's receipt) and `generate_tax_receipt: false` (decision 0022);
  - it stores the id Zeffy returns (`record_offline_payment_in_zeffy`, which takes the Zeffy
    payment's advisory lock first, as the webhook does).

  When Zeffy refuses, can't be reached or isn't connected (`ZEFFY_API_KEY` unset, as locally and
  in CI), the payment stays "not in Zeffy yet" (`in_zeffy` false, the reason in
  `payments.zeffy_error`), the member's page and the top of the list say why, and the nightly
  reconciliation writes it again. Zeffy takes no idempotency key, so each write is marked
  `unconfirmed` before it's sent, and an unconfirmed payment is looked for in Zeffy (a manual
  payment on the form, for that address and rate, not recorded yet) before it's written again. One
  try at a time: each takes the payment's write first (`payments.zeffy_write_claimed_at`, held two
  minutes), so the website's write and the nightly retry, or two runs, never both send it. The
  webhook can see the payment first: `apply_zeffy_payment` then links a manual Zeffy payment to the
  member's waiting check or cash payment at the same level instead of adding a second year. It does
  the same for a manual payment recorded without changing a membership (one that went to the review
  list first, its rate not mapped yet, say) when it's processed again: the flag's row goes, the
  check takes over its flag (an open unmapped or unmatched one closes as reprocessed, as applying
  it would), and the answer is `linked`, which the review list reports
  (`supabase/migrations/20261201000546_link_flagged_manual_payment.sql`, op-19k.9). While such a
  payment is on the review list (an open unmapped or unmatched flag for the member, at the level
  or with none), the website doesn't write the member's check or cash payment to Zeffy
  (`hand_recorded`): Zeffy would have it twice, and the flag would then be applied as a second
  year. Only existing members: a payment from someone without an account goes into Zeffy's
  dashboard, and the webhook makes the account. Tests: `lib/zeffy/offline-payments.test.ts` (the
  real client against a stand-in for Zeffy), `lib/zeffy/offline-payment-store.test.ts` (the write
  claim's and the review list look-up's requests),
  `lib/admin/member-payment*.test.ts`, `app/admin/members/[id]/*.test.tsx`,
  `supabase/tests/offline_payments_test.sql`, `supabase/tests/payments_race_test.sql` (the website
  and the webhook storing one Zeffy payment at once) and `e2e/admin-member-payments.spec.ts`.

- **There's always an administrator.** A trigger refuses to remove the last one, whoever tries: an
  administrator, someone in Supabase's SQL Editor, or deleting their account (deleting that user
  in Supabase Auth fails). Its error code, `OB001`, is what the Roles screen explains. Removals take
  turns (an advisory lock), so two administrators can't remove each other at the same moment.
- **A new project's first administrator** gets the role in SQL, because only an administrator can
  give roles. Once they've signed in, run this in the Supabase dashboard's SQL Editor:
  `insert into public.user_roles (profile_id, role) select id, 'admin' from public.profiles where email = '<their address>';`
  Setting up the production project is a human gate ([`docs/HUMAN_GATES.md`](docs/HUMAN_GATES.md)).
- **End-to-end tests** never give anyone the Administrator role: the test of the last
  administrator needs the fixture administrator to be the only one. They take back any role they
  give (`removeRole()` in `e2e/support/supabase-roles.ts`), because
  `supabase/tests/seed_test.sql` expects the fixture roles.

### Venue directors

A venue director is a member an administrator links to a venue, so they can add events there from
My Account (backlog V-2 to V-4, [decision 0030](docs/decisions/0030-venue-director-events.md); the
design is [`docs/design/venue-director-events.md`](docs/design/venue-director-events.md)). It isn't
a staff role: no `app_role` value, no admin screen and no Content Studio account.

- **The links** are rows in `venue_directors` (the member's profile, the venue's published Sanity
  `_id`, who added the link and when), from
  `supabase/migrations/20261221210000_venue_directors.sql`. They're kept in Supabase, not Sanity:
  any editor can change Sanity's content, and who works where is personal data. A check refuses a
  draft's or a release's id (they have a dot). A member reads only their own links;
  administrators read, add and remove every link (`private.has_role('admin')`); nobody updates
  one, and visitors get nothing. Deleting a member's account deletes their links.
  `supabase/tests/venue_directors_test.sql` tests it, including that no member can link
  themselves.
- **The Roles screen's Venue directors section** (`app/admin/roles/venue-director-*.tsx`, Server
  Functions in `lib/admin/venue-director-actions.ts`, the list in `lib/admin/venue-directors.ts`;
  the how-to is [`docs/volunteer-guide/roles.md`](docs/volunteer-guide/roles.md#venue-directors)):
  an administrator adds a link by the member's address and a venue from the published ones, and
  removes links. The page and each Server Function check the Administrator role, and an add checks
  that the venue is still published. The list says when a director's membership isn't active, and
  when a venue isn't published any more (only a draft, or nothing, is left in Sanity), so the link
  does nothing. The venues come from Sanity's API, not its CDN
  (`sanity/content/venues.ts`), so the section waits for Sanity and the roles above it don't.
- **Who directs a venue right now:** `getDirectedVenues()` in `lib/venues/directors.ts` (server
  only) gives the venues a member's links point to that are still published, while their
  membership is active, at any level (decision 0041). It reads as the signed-in member, so row
  level security gives only their own links.
  My Account and the event form ask it on every request, so a removed link, an ended membership or
  an unpublished venue counts at once.
- **Adding events (V-4):** My Account shows a card for each venue the member directs
  (`app/(site)/account/venue-card.tsx`), with the venue's page and **Add an event**: the members'
  gig form with the venue filled in, at `/account/venues/<the venue's _id>/events/new`. What they
  send goes the way a member's gig does, with a mark and limits of its own (see
  [Member gig submissions](#member-gig-submissions)).
- **The seed** links one fixture member to one fixture venue (see
  [Fixtures and seed data](#fixtures-and-seed-data)), which the end-to-end stand-in for Sanity
  publishes too. To add it to a stack seeded before the table existed, after
  `supabase migration up`:
  `awk '/^-- Venue directors\./,/^$/' supabase/seed.sql | docker exec -i supabase_db_obs-platform psql -U postgres -v ON_ERROR_STOP=1`.
  Loading it again changes nothing. End-to-end tests remove every link they make
  (`unlinkVenues()` in `e2e/support/supabase-roles.ts`) and never the seed's.

## Content Studio (Sanity)

Editors manage the site's content in the Content Studio at `/studio`: Sanity Studio, embedded in
the app (`sanity.config.ts`, `app/studio/[[...tool]]/page.tsx`). The content lives in Sanity's
hosted Content Lake, with no local copy, so local development connects to a Sanity project's
`development` dataset, never the production one. Editors' instructions are in
[`docs/volunteer-guide/`](docs/volunteer-guide/).

### Connecting a Sanity project

The Society's own Sanity project holds the live content, and no token for it goes on the factory
server (decision 0036). Creating Sanity projects, datasets and tokens is a human gate
([`docs/HUMAN_GATES.md`](docs/HUMAN_GATES.md)). Until a project is connected, leave the Sanity
variables in `.env.local` empty. The app then uses the project ID `placeholder`: it builds and runs,
`/studio` shows Sanity's "Project not found" screen, and no content loads.

With a project, set these in `.env.local`:

| Variable                        | Value                                                                   |
| ------------------------------- | ----------------------------------------------------------------------- |
| `NEXT_PUBLIC_SANITY_PROJECT_ID` | The project's ID, from [sanity.io/manage](https://www.sanity.io/manage) |
| `NEXT_PUBLIC_SANITY_DATASET`    | `development` (the default)                                             |
| `SANITY_API_READ_TOKEN`         | A token with the Viewer role (Manage → API → Tokens). It's a secret.    |
| `SANITY_API_WRITE_TOKEN`        | Optional: a token with the Editor role, for member gig submissions      |

Then, in Manage → API → CORS origins, add `http://localhost:3000` with "Allow credentials" ticked,
so the Studio can sign in from there. Every address that serves the site needs that entry.

The factory develops against a separate, development-only project with synthetic content
(decision 0012). Its values are in the factory's secrets file, `~/factory/secrets/.env`, under
other names: put `SANITY_PROJECT_ID`, `SANITY_DATASET` and `SANITY_API_TOKEN` (a Viewer token) in
`.env.local` as `NEXT_PUBLIC_SANITY_PROJECT_ID`, `NEXT_PUBLIC_SANITY_DATASET` and
`SANITY_API_READ_TOKEN`, without printing the token. Its CORS origins list `http://localhost:3000`
only, so open the Studio on port 3000.

### Loading the fixtures into Sanity

`pnpm fixtures:sanity` loads the Sanity fixtures from `scripts/fixtures/events.mts` (the venues
and their directory entries, the events), the Sponsor tier and Site settings into the
`development` dataset of the project in `.env.local` (`scripts/fixtures/sanity-fixtures.mts`). It
refuses any other dataset. It needs a token with the Editor role in `SANITY_API_WRITE_TOKEN`. Pass
it to the one command instead of keeping it in `.env.local`, where it would also turn on member gig
submissions, which write members' gigs into the dataset (see
[Member gig submissions](#member-gig-submissions)). On the factory server, the development
project's Editor token is `SANITY_EDITOR_TOKEN` in the secrets file:

```sh
SANITY_API_WRITE_TOKEN=$(awk -F= '$1 == "SANITY_EDITOR_TOKEN" { print substr($0, index($0, "=") + 1) }' ~/factory/secrets/.env) pnpm fixtures:sanity
```

The token only reaches the command's environment: nothing prints it, and the shell's history keeps
the command, not the token.

- Each document keeps its fixture's id (a venue's directory entry adds `-directory`), and the
  import writes it with `createOrReplace`. It reads those ids first and writes only the documents
  that differ, so a second run the same day reports "Nothing to write". It never touches drafts
  or other documents.
- Event dates count from today's date in Central Time, so a run on a later day moves them along.
- An editor's change to a fixture document is undone by the next run. Site settings is the
  exception: the import creates it, with the board's benefits table, only if it doesn't exist yet.

### The Society's starter content

`pnpm content:starter` writes a file with the Society's Site settings and some sample events and
posts (`scripts/sanity/starter-content.mts`). Parker imports it into the Society's project from his
own machine, and deletes the samples before launch:
[`docs/launch/starter-content.md`](docs/launch/starter-content.md).

Those commands use Sanity's own CLI, `pnpm exec sanity`. Its settings file, `sanity.cli.ts`, names no
project or dataset, so every command has to say which ones it's for (`--project`, `--dataset`).

### How it fits together

- **Private datasets** (decision 0001). Sanity answers anonymous queries on a private dataset as if
  it were empty, so the server reads everything, published or draft, with the read token
  (`sanity/live.ts`). The token never reaches the browser: it has no `NEXT_PUBLIC_` name, and
  `defineLive` gets `browserToken: false`.
- **Content model** (`sanity/schemas/`, backlog C-1): one file per document type in `documents/`
  (page, event, post, sponsor, sponsorTier, venue, directoryEntry, person, siteSettings), the
  page blocks in `page-blocks.ts`, shared objects in `objects/` (visibility, link, rich text),
  fixed choices in `options.ts` and custom validation in `validation.ts`. Volunteers' steps are in
  the guide's editing pages. When you change it:
  - Give every field a plain-language `description` for volunteers. `schemas.test.ts` fails
    without one.
  - Pages, posts and events carry `visibility`: `audience` is `everyone`, `members` or `levels`,
    with `levels` holding membership levels. M-7 gates on it on the server (decision 0001).
  - Venues are public: event pages, the ICS feed and each venue's own page show them. The venue
    directory is for active members only (M-9, decision 0041), so its booking contacts and notes
    live on `directoryEntry`. Read those entries only through `sanity/content/directory.ts`, and
    never with `...`.
  - Site settings is a singleton (document ID `siteSettings`, registered under
    `document.singletons` in `sanity.config.ts`). Its benefits table starts as board-decisions §1,
    and its **Zeffy sends renewal reminders** switch starts off (the daily job reads it).
  - Web addresses: pages at `/<slug>`, events at `/events/<slug>`, posts at `/blog/<slug>`, venues
    at `/venues/<slug>` (`sanity/paths.ts`, which the Presentation tool uses too). A page can't take
    a slug from `RESERVED_PAGE_SLUGS`, and a test keeps that list in step with the routes in `app/`.
  - Event start times and post dates are entered in Central Time (`SOCIETY_TIME_ZONE`) and stored
    in UTC.
  - `schemas.test.ts` and `sanity/studio-config.test.ts` run Sanity's own schema compiler,
    document validation and Studio configuration (`createWorkspaceFromConfig`) with a stand-in
    client, so they need no Sanity project.
- **Live preview.** The Studio's Presentation tool shows the site next to the document being
  edited. It opens `/api/draft-mode/enable` with a secret, which the route checks with Sanity before
  turning on Next.js draft mode. In draft mode, pages read drafts (`getDynamicFetchOptions()` in
  `sanity/live.ts`), text carries invisible markers that make it clickable for editing, and the page
  re-renders each time the Studio reports an edit (`app/(site)/draft-mode/visual-editing.tsx`).
- **Shared preview links.** The Presentation tool's share button turns on a link with a long-lived
  secret. Anyone who has it sees drafts without a Studio login, under a banner with an "Exit
  preview" button. Turning sharing off and on again stops old links working. Draft mode is not a
  membership: members-only content must stay locked for a draft-mode visitor (M-7).
- **Published changes** are on the site within a minute, whether or not anyone has it open. The
  menus, the footer, the Contact page's details and the privacy policy's email address usually take
  15 minutes, and half an hour at most; the next visit to a page after that can still show the old
  ones once. `sanityFetch()` and
  `sanityFetchForMenus()` in `sanity/live.ts` set the two limits, and
  [`docs/performance.md`](docs/performance.md#published-changes) says why there are two. A page that
  is open shows a change at once: `<SanityLive>` in `app/(site)/layout.tsx` listens for changes in
  every open page, previews included, and clears the cached content they touch
  (`sanity/refresh-content.ts`). That works only in a page opened since the last deploy.
  `<SanityLive>` needs no token, only the site's address in the CORS origins.
- **Pages built in the Studio** (backlog C-2) live at `/<slug>`: `app/(site)/[slug]/page.tsx`
  reads one with `getGatedItem("page", slug, PAGE_CONTENT)` and `ContentPage`
  (`components/templates/content-page.tsx`) draws it in its template. `lib/pages/blocks.ts`
  checks each block and turns it into the props of its component in `components/blocks/` (the
  map is in [`docs/design/approval-package.md`](docs/design/approval-package.md)). A block of an
  unknown type, or one that isn't complete yet, such as a draft's photo block with no photo, is
  left out. A hero as the first block opens the page instead of the page header. A viewer who may
  not see the page gets its header (title and intro, which are public) and `<MembersOnlyLock>`.
  - Photos come from Sanity's image CDN through next-sanity's `<Image>`, which applies the
    editor's crop and focal point (`components/blocks/sanity-image.tsx`). Videos play in
    YouTube's privacy-enhanced player, Vimeo's with tracking off, or Bandcamp's player, from an
    address built from the video's id (`lib/pages/video.ts`, which the Studio's link check uses
    too).
  - The blocks that fill themselves load their content with their own calls, never through the
    page's query. Sponsor logos: `listCurrentSponsors` (`sanity/content/sponsors.ts`; sponsors
    are public) gives the editor's picks or every current sponsor, never one past its last day
    (`endsAt`, a Central Time date), cached per day, and
    `components/blocks/current-sponsors.tsx` draws them with the Sponsors page's `sponsorLogo()`.
    Upcoming events: `components/blocks/upcoming-events.tsx` asks the events calendar's
    `loadUpcomingEvents` (`lib/events/load.ts`, P-2) for the next ones, each event once at its
    next date like the calendar's Coming up, and draws them with `eventCardProps`, so a viewer who
    may not see a members-only event gets "Location visible to members" instead of its venue. The
    venue directory is M-9's (see below). The board list and the volunteer form are P-5's (see
    [About & Volunteer](#about--volunteer)).
  - `[slug]` matches every address without a page of its own, so ESLint's
    `@next/next/no-html-link-for-pages` now flags any `<a href="/…">` written as a literal. Use
    `next/link`, or pass the address as an expression where a plain `<a>` is deliberate, as
    `<MemberFiles>` does.
  - An address with no page streams the not-found page with status 200 (the shell is already
    sent), and Next.js adds `noindex` so search engines skip it. `e2e/pages.spec.ts` checks this
    along with each template, the blocks and members-only pages. The not-found page is P-7's (see
    [Contact, privacy, terms and the 404 page](#contact-privacy-terms-and-the-404-page)).
- **The blog** (backlog P-3) is at `/blog`. `app/(site)/blog/page.tsx` lists posts with
  `listGatedItems("post", POST_LIST_CONTENT, { order: POST_LIST_ORDER })`, and `selectBlogPage`
  (`lib/blog/posts.ts`) keeps the posts that are out, in the category from `?category=`, 12 to a
  page (`?page=`). A later `publishedAt` schedules a post: the list leaves it out and its page is
  not found until then, except in a preview. That check runs on every request rather than in the
  cached GROQ answer, so a scheduled post shows the minute it's due without anyone publishing
  again. The category pills are links (`PillLinks`), so each filter has its own address and the
  tab title names it.
  - **It's hidden for now, behind one switch** ([decision 0041](docs/decisions/0041-board-prelaunch-feedback.md)).
    A build shows the blog only with `SHOW_BLOG=true`, which `next.config.ts` writes into it
    (`env.BLOG_SHOWN`). Without it, every address under `/blog`, and the Monthly digest screen made
    from its posts, answers with the 404 page (`rewrites()` in `next.config.ts`; the pages also
    refuse on their own). Code that shows or links to the blog asks `blogIsShown()` first, and
    `safeHref()` drops an editor's link to it (`lib/env/blog.ts`). The posts, the Studio's Blog
    posts list and the code stay. To bring it back, set the variable on Netlify and deploy again.
  - The post page (`app/(site)/blog/[slug]/page.tsx`, drawn by `components/blog/post-view.tsx`)
    shows the cover photo, the post's text (`RichText`), its files and its author from People
    (`POST_CONTENT`). A locked post shows only its headline, category, date and cover photo, as its
    card does, then `<MembersOnlyLock>`.
  - `e2e/blog.spec.ts` covers the list, the category filter, the cards' focus outline, a post,
    scheduled posts and the locks (`e2e/members-only-items.spec.ts` has the post page's locks in
    depth).
    `e2e/blog-hidden.spec.ts` checks the hidden blog's addresses, and follows every link a visitor
    can reach to see that none leads there.
- **Pages that show Sanity content** go under `app/(site)/`, the route group that holds the
  draft-mode tools; the Studio stays outside it. They read pages, posts and events through
  `sanity/content` (see [Members-only content](#members-only-content)). Inside `sanity/`, call
  `sanityFetch` inside a `"use cache"` function and resolve `getDynamicFetchOptions()` outside it,
  as in Sanity's guide
  [Sanity Live with Next.js Cache Components](https://www.sanity.io/docs/nextjs/cache-components).
  Every argument of that function is part of its cache key, used or not, so pass it nothing that
  differs from visit to visit, such as the time or the viewer. Everyone who asks for the same
  content shares one read, so `sanityFetch` gives up on an answer after 10 seconds
  (`SANITY_TIMEOUT_MS`), and the next visit asks again.
- **Sponsors** (backlog P-4): `/sponsors` (`app/(site)/sponsors/page.tsx`) shows the featured
  sponsor's spotlight, then every current sponsor grouped by tier (`components/sponsors/`). The
  home page's sponsor band (`components/home/home-sponsors.tsx`) shows the same spotlight and
  every current sponsor's logo. Both read `listCurrentSponsors([])`, so a sponsor leaves both the
  day after its `endsAt`. Tiers are data in the Studio (board decisions §8): `groupSponsorsByTier`
  orders them by their order field, then name, and a tier's logo placement applies on the Sponsors
  page only. The Studio allows one featured sponsor at a time, but its check can be stale when a
  sponsor is published, so `pickFeaturedSponsor` takes the one changed most recently
  (`_updatedAt`), then the lowest id.

## Members-only content

Any page, post or event can be limited to members, or to some membership levels (decision 0001,
backlog M-7). The rules are in `lib/members/access.ts`:

- `everyone`: anyone. `members`: any member whose membership is active. `levels`: an active member
  at one of the ticked levels. A missing or unknown audience is open to nobody.
- A membership is active while `profiles.expires_at` is in the future. Access ends at expires_at,
  with no grace period (board-decisions §4).
- Draft mode (Studio previews and shared preview links) never counts as a membership.
- Content saved for a level the Society no longer has stays members-only and readable: `band` counts
  as Artist and `business` as Sponsor (`RETIRED_LEVELS` in `sanity/schemas/options.ts`, decision
  0041). `sanity/content/stored-levels.ts` applies it to everything read from Sanity that holds
  levels: visibility, the benefits table and the perk codes. The Studio shows editors a warning on
  each, and changing any tick drops the old names. The rules of a list of levels are
  `levelListRules()` in `validation.ts`, in place of Sanity's own check, whose error would keep an
  editor from publishing.

**Reading content.** Pages, posts and events are read only through `sanity/content`:

```ts
const post = await getGatedItem("post", slug, "{ excerpt, body }");
// post.access: { allowed: true }, or { allowed: false, reason: "sign-in" | "join" | "renew" | "level" }
// post.content: { excerpt, body } when allowed, otherwise null
```

- The loader first works out who is viewing (`getViewer()` in `lib/members/viewer.ts`: the session,
  then the member's own profile row). It then asks Sanity with the viewer's active level as
  `$memberLevel`. The query (`sanity/content/gated-query.ts`) fills in `content` only when that
  level can see the item, so the item's members-only fields never leave Sanity for anyone else.
  The loader then checks again with `checkAccess`.
- Each type's public fields are fixed in `PUBLIC_FIELDS`, after the approved concept. A locked post
  shows its headline, category, date and cover photo, a locked event its title, date, time, prices
  and photo and whether a member posted it (not the venue), and a locked page its title and intro.
  Everything else goes in `content`.
- `listGatedItems(type, content, { filter, params, order, limit })` does the same for lists, feeds
  and sitemaps. `listPublicItems` takes the same arguments but always asks as a visitor, for
  published content only, whoever is signed in and even in a preview: for what goes out to
  everyone, such as the monthly email digest.
- The gate covers the item a loader returns, not other documents its GROQ reads. So `content`,
  `filter` and `order` are fixed strings in the code. Values go in `params`, never built from
  request input. And:
  - No `*` outside quotes: the loaders refuse it, because a query of the whole dataset reads other
    documents without their gates. Load other pages, posts and events, and the lists that fill a
    block (upcoming events, sponsor logos, the venue directory), with their own loader call. They
    refuse `documents::` functions too: `documents::get()` follows a reference the way `->` does.
  - A dereference (`->`) skips the target's gate. Venues, people and sponsors can be dereferenced
    freely. From a page, post or event (`link.internal`), take only `LINK_TARGET`:
    `{ _type, "slug": slug.current, title }`. In `content`, each `->` needs a projection that lists
    the fields it reads. The loaders refuse `internal->`, `internal->{ ... }`, and a bare `@` or `^`
    inside the projection, where it stands for the whole other document: `internal->{ "doc": @ }`,
    `internal->{ true => @ }`, `internal->{ "x": body[]{ "doc": ^ } }`. `@.slug.current` and
    `@{ title }` list fields, and the `@` in an array filter (`tags[@ != "x"]`) is the element.
  - `filter` and `order` use public fields only: a filter on a members-only field answers questions
    about it, and an order on one leaks its ranking.
- Loaders run at request time and read the session, so call them inside `<Suspense>`. Results are
  cached for a minute per query and viewer level, never per person, so a visitor never gets an
  entry a member's visit filled. Previews always read Sanity. `e2e/shared-content.spec.ts` checks
  this with the cache filled by each kind of viewer first.
- ESLint refuses `sanityFetch`, the Sanity `client` and `createClient` anywhere else, and any
  dynamic `import()` of their modules (`eslint.config.mjs`; `sanity/content/lint-guard.test.ts`
  proves the rule works). The menus
  (`sanity/site-chrome.ts`: public page titles and links) and the draft-mode route are the only
  exceptions. Put new reads in `sanity/content/`.

**The venue directory** (backlog M-9) is read with `listDirectory()` in `sanity/content/directory.ts`,
whatever page shows it (`components/blocks/venue-directory.tsx`):

- It's for active members only, at every level (decision 0041), on a page for everyone too. Anyone
  else gets a lock that asks them to sign in, join or renew: no search box and no rows.
- The loader asks Sanity only for someone with an active membership, and the query itself returns
  nothing when `$memberLevel`, the viewer's active level, is null.
- A venue's own page shows active members the entry's notes, through `getVenueNotes()` in the same
  file, and nobody a booking contact. Everyone else sees what the venue itself holds.
- A venue holds only public fields (name, address, map link), so an event that dereferences
  `venue->` can't reach a contact. Read Directory entries only through that file: never with `...`,
  and never from another document's query.
- A list of venues is the directory too. The sitemap lists only the venues that events for everyone
  are at, and the gig form offers its list to active members only.

**Checking the dataset is private.** `pnpm check:dataset` asks Sanity, without a token, for anything
in the dataset named in `.env.local`, and fails (exit 1) if it gets any of it back, naming
members-only pages, posts and events and the venue directory's entries, and counting booking
contacts. Sanity answers an anonymous query on a private dataset with 200 and an empty
result, so the check reads the result, not the status. With `SANITY_API_READ_TOKEN` set, it also
confirms there is published content to find; it exits 2 when it can't tell. It counts only documents
whose IDs have no dot: Sanity never shows the others (its own system documents, drafts) to anyone
without a token, even in a public dataset, so on a new dataset the check exits 2 until something is
published. Run it when a dataset is created or the plan changes: a lapsed trial or a downgrade turns
private datasets public. The launch runbook (Q-5) runs it against production.

### Members-only files

Files only members may download (PDFs, documents, audio) live in the private Supabase Storage bucket
`member-files`, never in Sanity, which serves every upload publicly by URL, even from a private
dataset (decision 0001). The migration is `supabase/migrations/20261126083600_member_files.sql`:

- Each file has a row in `public.member_files`: its title, its object in the bucket
  (`<id>/<file name in safe characters>`), the name it downloads as, and who may download it:
  `members` (any active member) or `levels` with the levels listed. Never everyone: public files
  belong in Sanity.
- Row level security and the Storage policies apply the same rule as pages
  (`private.has_member_access`). A member reads the row of, and can download, list or sign a link
  to, only the files their active membership allows. Visitors get nothing. Editors and
  administrators add and remove files and see them all. Nobody changes a file in place.
- The site's link to a file is `/files/<id>` (`app/files/[id]/route.ts`). It sends visitors to sign
  in and back, checks the member's access again with `checkAccess`, then redirects to a Storage link
  signed as the member, which works for 60 seconds and downloads the file. Members who may not have
  it get a short page saying why (renew, join, or not available to them). Nothing is cached.
- Tests: `supabase/tests/member_files_test.sql` (every audience and level, the `expires_at`
  boundary, editors, and moderators and membership managers, whose roles give them no files) and
  `e2e/member-files.spec.ts` (Supabase's REST and Storage APIs as a visitor, a lapsed member, a
  member at the wrong level and an allowed one, then the download link). CI starts Storage for them.
- **Adding files.** Editors and administrators upload them at `/admin/files`
  (`app/admin/files/`, Server Functions in `lib/admin/member-files-actions.ts`). The browser sends
  the file straight to Storage through a one-time upload link the server makes for them, so large
  files never pass through the website's server (hosts cap request sizes). Then the server checks
  Storage has it and adds its row, which is what lets members download it. Removing deletes the row
  first, so access ends at once, then the file. Volunteers' steps:
  [`docs/volunteer-guide/members-only-files.md`](docs/volunteer-guide/members-only-files.md).
- **Showing the lock.** `<MembersOnlyLock>` (`components/members/members-only-lock.tsx`) is what a
  viewer who may not see an item gets, worded for `access.reason`: sign in or join, join, renew, or
  which levels it's for. It wraps D-3's `LockOverlay`. The post page
  (`app/(site)/blog/[slug]/page.tsx`) shows how the pieces fit, and `e2e/members-only-items.spec.ts`
  proves it for a visitor, a member, a member at another level and a lapsed member: the lock, and
  no members-only text in the HTML or the RSC payload, even right after a member's visit or in a
  preview.
- **Attaching files.** Pages, posts and events have a `memberFiles` field: link text and the file's
  code (its id). Put `memberFiles[]{ title, fileId }` in the item's members-only `content` and render
  it with `<MemberFiles>` (`components/members/member-files.tsx`), which links each one to
  `/files/<id>` with plain `<a>` tags: `next/link` would prefetch them and mint download links.

## My Account

`/account` (`app/(site)/account/page.tsx`, backlog M-8) is the signed-in member's own page:

- **Membership:** level, status, renewal date and auto-renew, from the member's own profile row
  (`getMyAccount()` in `lib/account/my-account.ts`). The status is worked out from `expires_at` as
  the page renders (`lib/members/membership.ts`), by the database's rule: ended once `expires_at`
  has passed, and "Expiring soon" within 30 days on the Society's calendar, except for members on
  yearly auto-renew, which renews by itself. A lapsed member gets a Renew button, and someone who never
  paid a Join button (both go to `/join`, M-4). A lapsed member on auto-renew gets the link to Zeffy
  first, to update their card, and then the Renew button: Zeffy tries a failed renewal again for a
  while, and a membership bought here meanwhile would be a second one (decision 0021). While a payment
  of theirs waits on the payment review list (M-5), because its rate isn't mapped or its address
  didn't match, the card says that we have it and are checking it, in place of all of these. Which
  payments count is the daily job's rule for its emails ([Daily jobs](#daily-jobs)):
  `waitingPaymentCounts()` in `lib/members/membership.ts`.
- **Manage payment or auto-renew** (M-6): a link to Zeffy on the membership card, for members whose
  latest membership payment was made online on Zeffy and for members on auto-renew. Zeffy keeps
  their card, their auto-renew and their receipts (decision 0007). Members who paid by check or cash,
  or came in with the import, get no link. Instead the card tells them that renewing online with
  auto-renew on makes their membership renew by itself. See
  [Zeffy (payments)](#zeffy-payments).
- **Member perks:** the benefits of the member's level and the perk codes for it, from Site
  settings: the benefits table, and the codes in the Studio's **Member perks** tab
  ([`docs/volunteer-guide/site-settings.md`](docs/volunteer-guide/site-settings.md)). The codes are
  members-only (board decisions §1, §5 and §6). `getMemberPerks()` in
  `sanity/content/member-perks.ts` asks Sanity only for an active membership, and only for that
  level's rows, then checks each row's levels again. Every other query of Site settings lists the
  fields it reads, so none sends a code. `e2e/account.spec.ts` checks that a lapsed member, an
  Individual member (for the Sponsor code) and visitors never get them.
- **Your details:** first name, last name and phone. `saveProfile` (`lib/account/profile-actions.ts`)
  saves them as the member, so row level security and the column privileges apply: members never
  change their level, status or `expires_at` (`supabase/tests/profiles_test.sql`). A new name goes
  to MailerLite after the answer is sent (see [MailerLite member groups](#mailerlite-member-groups)).
- **Newsletter and announcements:** the two email switches, Monthly newsletter and Event
  announcements, read from MailerLite and saved there (decision 0016; see
  [Newsletter signup and email switches](#newsletter-signup-and-email-switches)). Shown only while
  MailerLite is connected, with their own loading boundary.
- **Your artist listing:** for an active Artist member, and for a former one who filled one in: where
  their listing stands in the public Artist Directory and why, with the links to change it and the
  button to opt out or back in (see [Artist listings](#artist-listings)). It has its own loading
  boundary, and nobody else sees anything of it.
- **Your venue:** a card for each venue the member directs, with the way in to add an event there
  (see [Venue directors](#venue-directors)). Nobody else sees it. It has its own loading boundary,
  and like My gigs it stays off until the website can write to Sanity.
- **My gigs:** the gigs the member sent and where each one stands, with the way in to submit a gig
  while their membership is active (see [Member gig submissions](#member-gig-submissions)). Anyone
  else sees it only for gigs they sent before, without the way in. It has its own loading boundary,
  and it stays off until the website can write to Sanity.
- **My listings:** the member's classifieds listings and where each one stands, with a link to My
  listings, where they renew and remove them (see [My listings](#my-listings)). It has its own
  loading boundary, so the rest of the page doesn't wait for the listings or fail with them.
- Links to set a password, to change the sign-in address (see
  [Changing the sign-in address](#changing-the-sign-in-address)) and to post a classifieds listing,
  and Sign out.

## Member gig submissions

Members send their gigs to the events calendar from My Account (decisions 0003 and 0041, backlog
N-1): the form at `/account/gigs/new`
(`app/(site)/account/gigs/new/`). A gig never goes on the site by itself. It becomes a Sanity
draft event, `drafts.<id>`, with `submittedBy` (the member's profile ID and name) and
`submissionStatus: "pending"`, which an editor reviews and publishes in the Studio
([`docs/volunteer-guide/events-and-venues.md`](docs/volunteer-guide/events-and-venues.md)).
`submittedBy` stays on the event until the daily job deletes the member's account, 5 years after
their membership ends, and takes it off (decision 0034, [Daily jobs](#daily-jobs)). The Events page
marks each event that has a `submissionStatus` as posted by a member, and every other one as posted
by the Society (decision 0041). It never says which member. With an Artist member's gig it shows the
photo from their directory listing, while that's public ([Artist listings](#artist-listings)).

- **Who:** every member whose membership is active, at any level (`checkMembership()` in
  `lib/members/access.ts`). My Account shows the link only to them, the page shows everyone else
  why there's no form, and the Server Function, `submitGig` in `lib/gigs/gig-actions.ts`, checks
  the session and the membership again before anything else. The member is whoever is signed in:
  nothing in the form names them.
- **Fields:** title, date and start time (Central Time, in the future, within two years), the
  venue (one from the list, or Somewhere else with a name, an address and an optional https map
  link), an optional price, the description, and an optional photo with its description (the alt
  text, needed with a photo). `checkGig()` in `lib/gigs/gig-state.ts` checks them in the form
  first, and again on the server. The photo must be a JPEG, PNG or WebP of up to 4 MB; the server
  goes by its first bytes, not the type the browser names. The photo travels with the form, so
  `next.config.ts` lets Server Functions take up to 4.5 MB (Netlify takes about 4.5 MB of image in
  a request, 6 MB less its Base64).
- **The drafts:** `gigDrafts()` in `lib/gigs/gig-documents.ts` builds them: category Concert, no
  repeats, open to everyone, a web address from the title and date, the description as rich text.
  A listed venue must still be published when the gig is sent. A new venue becomes a draft venue
  too, and the event points at it as the Studio does for a venue created from an event: a weak
  reference with `_strengthenOnPublish`, which Sanity makes a normal one when the event is
  published (the Studio publishes the event only once the venue is). Venue and event go in one
  transaction, each created, never replaced.
- **The write token** is `SANITY_API_WRITE_TOKEN`, server-only (an Editor token: a Viewer token
  can't write). Only `sanity/content/gig-submissions.ts` reads it, a server-only module. The daily
  job uses it through that module (`gigSenderStore()`), to take deleted members' names off their
  gigs. Without it, or without a Sanity project, the form and its link stay off. The photo is
  uploaded under a plain file name (`gig-photo.<ext>`), not the one on the member's device. Like
  every Sanity image, an uploaded photo can be opened by anyone with its address, even before the
  gig is published.
- **Tests:** `lib/gigs/*.test.ts` (the checks, the drafts, and the Server Function refusing members
  whose membership ended and people who never paid, with nothing written),
  `sanity/content/gig-submissions.test.ts`, the form's tests, and
  `sanity/schemas/schemas.test.ts`, which runs the Studio's own validation on the drafts.
  `e2e/gig-submission.spec.ts` sends gigs through the e2e stand-in for Sanity, which takes writes
  with its made-up write token: the drafts stay unpublished, a member's request sent again by
  someone whose membership ended, or who never paid, is refused, and the write token never reaches
  the browser.
- **The editors' review (N-2):** the Studio's **Member submissions** list, under Events
  (`sanity/structure.ts`): events whose `submissionStatus` is `pending`, as the Studio sees them
  (drafts in place of their published copies). `sanity/gig-review.tsx` changes an event's actions
  (`withGigReview`, in `sanity.config.ts`). On a member's gig, **Publish** keeps the Studio's own
  checks but sends one Actions API request, an edit setting `submissionStatus: "published"` and the
  publish, which Sanity applies together or not at all. A new venue must be published first: the
  Studio's validation says so on the Venue field and keeps Publish off. **Decline** sets
  `"declined"` on the draft after the editor confirms in a dialog, and **Schedule** is hidden until
  the gig is published. Both run with the editor's own Studio sign-in. The Studio doesn't turn a
  custom action off for a role that can't change documents (Viewer), whose change Sanity refuses,
  so Decline asks `useDocumentPairPermissions` for `update`, as the Studio's own actions do: it's
  off while that loads, and off with the reason as its tooltip when the role can't.
- **The editors' email (N-2):** once `submitGig` has saved the drafts, it leaves
  `emailEditorsAboutGig()` (`lib/gigs/editor-notice.ts`) to `after()`, so the member's answer
  doesn't wait. Everyone with the Editor role gets `emails/gig-submitted.tsx`, with a link to
  `/studio/structure/memberSubmissions;<event id>`. The editors' addresses come through the service
  role; each email has an idempotency key per gig and editor, and a failure is logged without the
  address. Tests: `sanity/gig-review.test.tsx` (the actions, and the statuses a gig goes through),
  `sanity/studio-config.test.ts` (the list's filter, run with groq-js),
  `lib/gigs/editor-notice.test.ts`, `emails/gig-submitted.test.ts`, and an e2e test that the
  fixture editor's email arrives in Mailpit with the link.
- **My gigs** (N-3): My Account lists the member's gigs. `listMemberGigs()` in
  `sanity/content/gig-submissions.ts` reads every event whose `submittedBy.profileId` is theirs,
  drafts and published copies alike, with the write token in the `raw` perspective, for that member
  alone. `myGigs()` in `lib/gigs/my-gigs-state.ts` says where each one stands: **Published** once
  it has a published copy, whatever that copy's `submissionStatus` says; **Declined** when an editor
  has declined the draft (`submissionStatus: "declined"` on the draft, which stays), or unpublished
  the gig (the Studio's Unpublish leaves a draft that still says `"published"`, which no editor is
  asked to review); otherwise **Waiting for an editor**. A published gig links to its page. Gigs
  drop off the list once their date has passed, except those still waiting, which count against
  the limit below. Members who can no longer post gigs (when their membership has ended, say)
  still see the ones they sent, without the form.
- **Limits** (N-3, decision 0003): at most 5 gigs waiting for an editor at one time
  (`PENDING_GIGS_MAX`), counted in Sanity by the form's page, My Account and the Server Function;
  and a basic rate limit, a member's gigs at least 30 seconds apart and at most 10 a day
  (`SECONDS_BETWEEN_GIGS` and `GIGS_PER_DAY` in `lib/gigs/gig-state.ts`). The database keeps the
  pace: `record_gig_submission()`
  (`supabase/migrations/20261221232000_venue_event_submissions.sql`) records each gig, who and when,
  one at a time under a lock, or refuses it with OB401 (too soon) or OB402 (the day's limit). The
  record is for the service role only, and a gig that then fails to save is taken back
  (`lib/gigs/gig-limits.ts`). The spacing also keeps two gigs sent at once from both passing the
  count of gigs waiting. The limits come after every other check, so a refused gig uploads nothing.
  The photo's limits are the ones above. Since N-3, gig submissions also need
  `SUPABASE_SECRET_KEY`, as the classifieds do.
- **Events from venue directors** (V-4, [decision 0030](docs/decisions/0030-venue-director-events.md)):
  the same form, checks, drafts, Studio list and actions, email and My gigs. What differs:
  - **The venue is fixed.** `submitVenueEvent` in `lib/gigs/gig-actions.ts` takes the venue the form
    names only if the member directs it right now (`venueEventAccess()` in `lib/gigs/submitter.ts`).
    So it refuses a changed form, a removed link, an ended membership and an unpublished venue.
  - **The draft says so:** `submittedBy.directorOf` points at the venue, weakly, so it never keeps
    anyone from deleting it. The Studio's list shows **Venue director**, and the field is read-only.
    A gig a director sends with Submit a gig is a member's, even at their own venue.
  - **Limits of their own:** 20 waiting and 25 a day for each venue they direct
    (`PENDING_VENUE_EVENTS_MAX`, `VENUE_EVENTS_PER_DAY`), apart from their own gigs' 5 and 10. The
    database's record keeps the venue (`gig_submissions.venue_id`). The 30 seconds hold between any
    two things a member sends.
  - **One email per sitting:** the editors hear about an event only when none of the others the
    director sent for that venue is waiting. A month of shows would otherwise be 20 emails for each
    editor, out of the 100 a day on Resend's free plan, sign-in emails included.
  - **Tests:** the refusals, limits and emails in `lib/gigs/gig-actions.test.ts`, with the real link
    and membership rules; the venue's limits in `supabase/tests/gig_submissions_test.sql`; and
    `e2e/venue-events.spec.ts`, with a changed form, a link removed and a membership ended while the
    form is open.
- **Tests (N-3):** `lib/gigs/my-gigs-state.test.ts`, `lib/gigs/gig-limits.test.ts`, the limits in
  `lib/gigs/gig-actions.test.ts`, `app/(site)/account/gigs-card.test.tsx`,
  `supabase/tests/gig_submissions_test.sql` (privileges and the limits) and
  `gig_submissions_race_test.sql` (two gigs at once, through two sessions), and
  `e2e/my-gigs.spec.ts`: My Account's list with drafts that stay off the site, the fifth gig
  waiting, the pace, and a member whose membership has ended.

## Classifieds listings

Active members, at any level, post listings in the three categories at `/account/listings/new`
(backlog K-1, board decisions §7: `app/(site)/account/listings/new/`, with its Server Functions in
`lib/listings/listing-actions.ts`). Everyone sees Musicians Wanted / Available and Gear. Only active
members see Member Connect
([decision 0041](docs/decisions/0041-board-prelaunch-feedback.md)). The table, the photo bucket and
their rules come from `supabase/migrations/20261126210923_listings.sql`, the categories from
`20261230021500_classifieds_three_categories.sql` and the rules for up to three photos from
`20261230080000_three_listing_photos.sql`. `supabase/tests/listings_test.sql` tests who can do what,
and `e2e/listings.spec.ts` tests the form.

| Who                                            | `listings`                                                                                                   | Photos (bucket `listing-photos`)                                                      |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| A visitor                                      | reads live listings in the public categories until their `expires_at`                                        | sees those listings' photos                                                           |
| An active member                               | reads live listings in every category and all their own; submits; changes what they wrote; deletes their own | sees live listings' photos; uploads into their own folder; sees and removes their own |
| A member whose membership ended, or never paid | reads what a visitor reads and all their own; deletes their own; can't submit or change them                 | sees what a visitor sees and their own                                                |
| Moderators and administrators                  | read every listing; change its status and `reject_reason`, never what the poster wrote                       | see every listing's photo                                                             |
| Server code using the service role             | reads and deletes any listing; changes its status and dates                                                  | everything                                                                            |

- **A new listing waits for a moderator.** It starts `pending` whatever the request says: members
  can't insert the status or the dates. Approving it (`status` `live`) sets `approved_at`, and
  `expires_at` 60 days later. A poster's change sends a listing back to `pending`, so nothing
  reaches the public unreviewed. Nobody sees a live listing after its `expires_at`, even before the
  daily job (K-4) marks it `expired`. The job deletes it 30 days later, with its photos (decision
  0029).
- **Who sees a category** is set in two places, so change them together: its `audience` in
  `LISTING_CATEGORIES` (`lib/listings/listing-state.ts`), which the pages, the form and the emails
  go by, and the table's two SELECT policies, which decide it for every API and for the photos. The
  migration moved Merch listings to Gear and Street Team listings to Member Connect. The database's
  category type still has the two old names, and the `listings_category` check refuses them:
  Postgres can't take a name out of an enum, and a new type in its place breaks the queries that
  open connections have already prepared.
- **Who may change which columns** is checked by a trigger, `private.check_listing_change()`:
  posters and moderators are the same database role, so row level security alone can't tell their
  changes apart. Server code with the service role may change only the status and the dates.
- **Up to 3 photos, 10 MB together** (decision 0041). They go in the private bucket
  `listing-photos` as JPEG, PNG or WebP, and the listing keeps their names in the poster's order
  (`photo_paths`). The browser makes each one smaller first (`lib/photos/shrink-photo.ts`, as for an
  artist's listing): 1,600 pixels on its longest side, as a JPEG, without what the camera saved with
  it. As with members-only files, it uploads them straight to Storage through one-time links the
  server makes, and then the server adds the listing. The database holds the limits, whatever a
  request says: the `listings_photo_paths` check for the number, and the trigger
  `private.pin_listing_photos()` for the size Storage recorded for each.
- **Whose photos, and who sees them.** A photo's name is
  `<profile id>/<random id>.<jpg|png|webp>`, and a listing can show only photos in its poster's
  folder, so no listing can make another member's upload public. A photo belongs to one listing, and
  is visible to whoever can read that listing: anyone, visitors included, can sign a link to each
  photo of a live listing in a public category, but only active members to those of one in Member
  Connect, and only the poster and the moderators to a pending one's. A photo stays while a listing
  shows it.
- **A listing shows only the photos the moderators saw.** A listing can name only photos already in
  Storage, and it keeps each object's version (`photo_versions`, in the same order, set by
  `private.pin_listing_photos()`). The Storage policy shows a photo only while the object is still
  that version. Storage's API won't overwrite a photo, but an upload link made with `x-upsert` can
  replace its object for two hours, past the policies. A replaced photo stops showing, to visitors
  and moderators alike, until the poster submits a new one, which goes back to the moderators. The
  listing's other photos still show. A signed link checks the policies only when it's made, so make
  links with `signListingPhotos()` (`lib/listings/photo-links.ts`), which signs each photo for the
  version the listing keeps: a link without the version keeps serving a replaced photo until it
  expires.
- **Contact preference:** `email`, where people write through the website and the poster's address
  stays private (see [Public listings](#public-listings)), or `phone`, the number on the poster's
  profile, which the live listing shows to everyone who sees it, signed in or not (decision 0025).
  The form offers phone only when the profile has a number, and its phone choice says the number
  will be shown publicly, or to members when the category is Member Connect.
- **The fixture listings** (`scripts/fixtures/listings.mts`) are the seed's last section. To load
  them into a database that got the migration with `supabase migration up` (no reset), run
  `awk '/^-- Classifieds listings\./,0' supabase/seed.sql | docker exec -i supabase_db_obs-platform psql -U postgres -v ON_ERROR_STOP=1`.
  Loading them again changes nothing.

### My listings

`/account/listings` (backlog K-4: `app/(site)/account/listings/`, with its Server Functions in
`lib/listings/my-listings-actions.ts`) lists the member's own listings, newest first, whatever their
status: awaiting review, live until when, not approved (with the moderator's reason) or expired
(since when, and when it will be deleted). The daily job takes listings down after their 60 days and
deletes them 30 days later (see [Daily jobs](#daily-jobs)), and the page counts a live listing past
its `expires_at` as come down even before the job runs.

- **Renew** appears on a live listing from 5 days before it comes down (on the Society's calendar,
  the day the reminder email goes out) and on a listing that has come down, for a member whose
  membership is current (as for posting). The listing stays up, as it is, for 60 days from the
  renewal: `status` `live`, `approved_at` now and `expires_at` 60 days later, as approving does.
  A renewal gets no new review, since the listing is exactly what a moderator approved; any change
  a poster makes still goes back to the moderators. That's
  [decision 0018](docs/decisions/0018-classifieds-renewal.md) (option A of Parker's question
  Q-20261127-221243-29891). Never a pending or rejected listing, nor one a moderator took down.
- **Members can't write the status or the dates**, so `renewListing` calls `renew_listing()`
  (`supabase/migrations/20261127223233_listing_renewal.sql`) with the service role, passing the
  member's id from their session. The function checks whose listing it is, the membership and the
  window itself, and changes nothing when a check fails; the page then says why. The page's rule
  (`lib/listings/my-listings-state.ts`) is the same one, so what it offers, the database allows.
- **Remove** deletes the listing as the member (row level security lets posters delete their own),
  after a confirmation, then its photos from Storage.
- **The reminder email links to `/account/listings?renew=<listing id>`**: that listing comes first,
  marked. The query string survives the sign-in redirect; a fragment wouldn't.
- My Account shows the same listings in a short list, with a link here.
- `supabase/tests/listing_renewal_test.sql` tests the renewal rules (who, when, what it changes),
  `lib/listings/my-listings*.test.ts` the page's rules and the Server Functions,
  `app/(site)/account/listings/my-listings.test.tsx` the list, and `e2e/my-listings.spec.ts` the
  page against the local stack.

### Moderation

Moderators and administrators approve or reject listings in the classifieds queue at
`/admin/classifieds` (backlog A-3 and K-2: `app/admin/classifieds/`, with its Server Functions in
`lib/listings/moderation-actions.ts`). It lists the pending listings oldest first, with their
details, photos and posters' first names and last initials. Moderators can't read profiles, so the
names, and the addresses the emails go to, are read with the service role (`SUPABASE_SECRET_KEY`),
only after the moderator's role has been checked.

- **Approve** makes the listing `live`, which starts its 60 days. **Reject** makes it `rejected`,
  with the moderator's reason, which the database requires (the `listings_rejected_reason` check).
  Either way the poster gets the listing-approved or listing-rejected email through
  `getEmailSender()`: Mailpit locally and in the tests, never real people. If the email fails, the
  decision stands and the moderator is told the poster wasn't emailed.
- **A decision applies to the version the moderator saw.** `listings.revision` counts the versions
  of what the poster wrote: `private.check_listing_change()` adds one with each change, whoever
  makes it, and ignores anything else written to it. The queue sends back the revision it showed,
  and the decision changes the listing only while it's still pending at that revision. A change the
  poster makes while the moderator looks (the listing stays pending) is never approved unseen: the
  moderator is told, and the queue shows the new version. The same check keeps two moderators from
  deciding on one listing twice.
- The queue shows every photo, each through a link signed for the version the listing keeps, so the
  moderator sees the photos that would go live. A photo replaced in Storage since doesn't sign, and
  the queue says so.
- `supabase/tests/listing_moderation_test.sql` tests the revision and the reason rule,
  `lib/listings/moderation*.test.ts` the Server Functions and the queue's reads, and
  `e2e/admin-classifieds.spec.ts` the queue against the local stack and Mailpit. The guide for
  moderators is `docs/volunteer-guide/classifieds-moderation.md`.

### Public listings

Everyone, visitors included, browses the live listings at `/classifieds` (backlog K-3, board
decisions §7: `app/(site)/classifieds/`, with its reads in `lib/listings/public.ts`), newest first,
filtered by category with `?category=` (`musicians-wanted`, `gear`, `member-connect`). Each listing
has its own page, `/classifieds/<id>`. Anything else at that address (a pending, rejected or expired
listing, one in Member Connect for anyone but an active member, or no listing) is a page not found.
It's the same page for all of them, so it doesn't say which it is, and it offers to sign in and come
back.

- **Member Connect is for active members** (decision 0041). For anyone else, its pill opens the
  members-only lock, "All" leaves its listings out, and the page never reads them
  (`readClassifieds()`). That includes staff without a membership of their own; moderators review
  its listings in the queue. Two people can open one of its listings without an active membership:
  the poster, for their own, and a moderator.
- **Listings are read as the viewer**, and each read asks for live ones itself, the list for the
  viewer's categories too: row level security also shows members their own listings and moderators
  all of them. Visitors and members can't
  read other members' profiles, so the posters' names ("Dale R.") come through the service role,
  which reads only the name columns, and the phone number of a poster who asked for calls. The links
  to a listing's photos are signed for the versions it keeps, for an hour; a photo replaced since
  doesn't sign, and the page shows the listing without it.
- **Anyone who sees a listing can write to its poster** (decision 0009): a name, an email address
  and a message, on the listing's page. In Member Connect that's active members, checked again when
  the message is sent, and the email tells the poster so. `sendContactMessage`
  (`lib/listings/contact.ts`) emails it to the poster's address, read with the service role and
  never returned to the page, with the address the sender gave as the Reply-To, so the poster
  answers with Reply (`emails/listing-message.tsx`; `getEmailSender()` sends it: Mailpit locally and
  in the tests). A signed-in member's name and address are filled in. A poster who chose phone shows
  everyone who sees the listing the number from their profile, signed in or not (decision 0025,
  which amends 0009), and gets no messages through the site (`sendContactMessage` turns them down).
  If they take the number off their profile, people write instead. Row level security is unchanged:
  profiles stay unreadable to visitors and other members, and the number comes through the service
  role with the poster's name.
- **A card's Contact button** goes to the form on the listing's page, `/classifieds/<id>#contact`. The
  listing streams in, and its photos have no height until they load, so on a phone both push the
  form down. `ArriveAt` (`components/layout/arrive-at.tsx`) goes to the form once the listing is
  there, and again as the photos load, until the visitor scrolls. On a computer the form is beside
  the listing, and its large scroll margin keeps the title in view.
- **Decision 0009's checks against spam, with no third party:**
  - a hidden field (`website`) that people never see and scripts fill in: the script is told the
    message went, and nothing goes;
  - a message may go only a few seconds after the page was made. The page gets its Server Function
    from `contactFormAction()`, which closes over the listing and that moment; Next.js encrypts
    what a Server Function closes over, so nobody can send a time of their own;
  - in a day, 10 messages per sender email address and per network address, and 20 per listing.
    `supabase/migrations/20261127195203_listing_messages.sql` adds `listing_messages` (the listing,
    the time and SHA-256 hashes of the two addresses: nothing anyone wrote; about a day of rows;
    service role only) and `record_listing_message()`, which counts and records one message at a
    time and only for a live listing. A message whose email fails is deleted again. The network
    address comes from Netlify's `x-nf-client-connection-ip` (or `x-real-ip`), never from
    `x-forwarded-for`, whose first entry the visitor writes; without one (locally) there's no
    network limit. An IPv6 address counts by its first 64 bits, since one connection normally has
    the whole /64 and can take any address in it; an IPv4 address written as IPv6 counts as the
    IPv4 address (`clientNetwork()` in `lib/site/client-address.ts`);
  - the email says the sender's address is unchecked, and shows links in the message as plain text
    (an invisible U+2060 inside each address, `unlinkText()` in `emails/_lib/format.ts`).
- **"Post a listing"** opens the form for anyone signed in (the form tells a member whose
  membership ended, or who never joined, to renew or join). A visitor gets a dialog asking them to
  sign in or join.
- `supabase/tests/listing_messages_test.sql` tests the limits and who can reach the table,
  `lib/listings/public*.test.ts` and `lib/listings/contact.test.ts` the reads and the sending,
  `components/classifieds/classifieds.test.tsx` the pages' parts, and `e2e/classifieds.spec.ts` the
  pages against the local stack and Mailpit.

## Artist listings

An Artist member's listing for the public Artist Directory
([decision 0041](docs/decisions/0041-board-prelaunch-feedback.md), item 5): their act's name, a
photo, contact details, a website and up to five social links. The table and its rules come from
`supabase/migrations/20261230050000_artist_listings.sql`, and who sees the photos from
`20261230060000_artist_photos_by_link_only.sql`. `supabase/tests/artist_listings_test.sql` tests who
can do what.

A listing is in the directory only while:

- its member has an active membership at the Artist level;
- it's filled in: an act name, and at least one way to reach the act (an email address, a phone
  number, a website or a social link);
- its member hasn't opted out;
- no administrator has hidden it.

Nothing copies the membership: the policies ask `private.is_active_artist()` each time someone
reads, so a membership that ends takes the listing down by itself, and a renewal brings it back. The
other three are the table's generated column `ready`.

| Who                                  | `artist_listings`                                                                                            | Photos (bucket `listing-photos`)                          |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------- |
| A visitor, or another member         | reads the listings in the directory: what the artist wrote, and nothing else about them                      | nothing: the site sends them each listing's photo         |
| An active Artist member              | adds their one listing; reads and changes it; opts out and back in                                           | uploads into their own folder; sees and removes their own |
| An artist whose membership has ended | still reads, changes and opts out their own, which the public doesn't see                                    | sees and removes their own                                |
| Administrators                       | read every listing; hide it or show it again (`hidden_at`), never change what it says or the artist's choice | nothing: the site sends them the photos                   |
| Server code using the service role   | records the answer an Artist gives when they pay: whether they opt out, and as of when                       | everything                                                |

- **Administrators hide a listing**, or show it again, at `/admin/artists` (`app/admin/artists/`,
  with its Server Function in `lib/admin/artist-listing-actions.ts`; their how-to is
  [`docs/volunteer-guide/artist-directory.md`](docs/volunteer-guide/artist-directory.md)). It lists
  every listing that's filled in, with whose it is and where it stands. It reads and changes them as
  the administrator, so row level security and the trigger below enforce the rule too.
  `lib/admin/artist-listing*.test.ts` tests it, and `e2e/artist-listing.spec.ts` in a browser.
- **Who may change which columns** is checked by a trigger, `private.check_artist_listing_change()`,
  as for the classifieds: artists and administrators are the same database role. It also records
  when a listing was hidden and by whom.
- **An artist's latest choice about being listed counts.** They make it on My Account, or in their
  answer to a question on Zeffy's membership form, which can reach the site late, or again. So
  `opted_out_as_of` says when they made the choice that stands: the trigger dates one made on My
  Account, and `record_artist_directory_answer()` dates an answer from its payment
  ([Zeffy](#zeffy-payments)).
- **The Artist Directory page** is `/artists` (`app/(site)/artists/`): each act's photo, name and
  ways to reach it, in the order of their names. `listArtists()` (`lib/artists/directory.ts`) reads
  it **as a visitor, whoever is asking**, with a client that has no session
  (`createVisitorClient()`, `lib/supabase/visitor.ts`): row level security also shows a signed-in
  artist their own listing, and an administrator all of them, whether or not they're in the
  directory. It reads the listings for each request, so one that's hidden or opted out is gone the
  next time someone looks.
- **On My Account**, an active Artist member gets a card: where the listing stands (in the
  directory, not filled in, opted out, hidden, or why it isn't shown), what it says, and a link to
  its form, `/account/artist-listing`. The form tells them it's public, and that members under 18
  need a parent's or guardian's permission to publish their contact details. The rules and wording
  are in `lib/artists/artist-listing-state.ts`, the Server Functions in
  `lib/artists/artist-listing-actions.ts`. Saving needs an active Artist membership; opting out
  doesn't, so an artist whose membership ended can make sure the listing doesn't come back when they
  renew.
- **The browser makes the photo smaller before it sends it** (`lib/photos/shrink-photo.ts`): 1,200
  pixels on its longest side, as a JPEG, the right way up. It draws the picture afresh, so what the
  camera saved with it, such as where it was taken, never leaves the member's device. Once the
  listing is saved, the photo it replaced is removed.
- **A small copy goes with it**, for thumbnails: 320 pixels, about 20 kB in place of 200. The browser
  makes it too, and the server keeps it beside the photo, as `<the photo's name>-small.jpg`, with the
  service role, because the bucket takes only photos' own names from members. It's removed with its
  photo. The photo's address with `&size=small` gives it, or the photo itself when it has none.
- **The site sends the photos itself**, from `/artists/<listing id>/photo` (`artistPhotoPath()`).
  The route reads the listing as the person asking, then fetches its photo with the service role
  (`SUPABASE_SECRET_KEY`), so a photo leaves with its listing, and the artist and administrators
  still see it. The address names the listing, never the member's account, which the photo's path in
  Storage does. Nobody but the artist sees a photo in Storage: whoever sees an object can sign a
  link to it for as long as they like, and that link would go on working after the artist opts out,
  the membership ends or an administrator hides the listing.
- **Photos count against Netlify's monthly allowance**, because the site sends them. So they load
  only as they come near the screen, and a browser that already has one asks whether it may still
  show it, and gets a short answer without the photo.
- **A photo that isn't there** (nothing checks that a listing's photo is still in Storage) shows as
  the drawn stage scene, as it does for a listing without one.
- **The Events page shows the photo too**, under the date of each gig the artist sent in, in the list
  and in Coming up (decision 0041, item 6). `lib/events/load.ts` gets the sender's account with the
  event, if the viewer may open the event, and looks for its photo in `directoryPhotos()`
  (`lib/artists/directory.ts`). That reads the listings **as a visitor** too, so one that isn't in
  the directory has no photo there, whoever is looking. The account stays on the server. An event a
  venue's director sent has no photo: it would be of the director's own act, not of who's playing.
  When the listings can't be read within 3 seconds, the calendar shows without the photos.
- **Photos share the classifieds' bucket**, so its upload rules cover them, and so does the deletion
  of a former member's folder ([Daily jobs](#daily-jobs)). Nobody reviews an artist's photo before
  it shows: an administrator can hide the listing.
- `lib/artists/*.test.ts` tests the rules, the reads and the Server Functions,
  `app/(site)/artists/[id]/photo/route.test.ts` who gets a photo, and `e2e/artist-listing.spec.ts`
  the form, My Account and the directory against the local stack.

## About & Volunteer

The About & Volunteer page (backlog P-5) is a page built in the Studio like any other: its text, a
**Board list** block and a **Form** block set to the volunteer sign-up. The editors' guide is
[`docs/volunteer-guide/pages.md`](docs/volunteer-guide/pages.md#the-volunteer-form).

- **The board list** (`components/blocks/board-list.tsx`) fills itself: `listBoardMembers`
  (`sanity/content/board.ts`) reads the people on the board (`boardMember`), by `boardOrder` and
  then name, with drafts in a preview. Nobody on the board, or Sanity out of reach: it draws
  nothing.
- **The volunteer form** (`components/blocks/volunteer-signup.tsx` and `volunteer-form.tsx`) takes
  a name, an email address, the ways to help that the block lists (`helpOptions`, up to 12) and a
  note (up to 1,000 characters). Its Server Function (`lib/volunteer/signup.ts`) emails the sign-up
  to the volunteer coordinator, with the volunteer's address as the Reply-To
  (`emails/volunteer-signup.tsx`; `getEmailSender()` sends it: Mailpit locally and in the tests).
  The site keeps no copy: the email is the only one.
- **Where sign-ups go** is Site settings' `volunteerCoordinatorEmail`, not an environment
  variable, so the Society changes it in the Studio. Only `sanity/content/volunteer-coordinator.ts`
  reads it: the Server Function from Sanity's API (not the CDN) for each sign-up, and the page only
  whether it's set (`volunteerSignupsOpen()`), so the address never reaches a browser. A test fails
  if any other source file names the field. Until it's set and published, the block shows a
  placeholder instead of the form. The e2e stand-in's settings name a made-up `example.com`
  address, which only Mailpit sees.
- **The classifieds' checks against spam** (decision 0009), with no third party:
  - the hidden `website` field: a script that fills it in is told the sign-up went, and nothing
    goes;
  - a sign-up goes only 3 seconds or more after the page was made. The block gets its Server
    Function from `volunteerSignupAction()`, which closes over that moment and the ways to help the
    page offered (anything else ticked is dropped); Next.js encrypts what a Server Function closes
    over;
  - in a day, 2 sign-ups per email address, 10 per network address and 30 for the whole site.
    `supabase/migrations/20261208160000_volunteer_signups.sql` adds `volunteer_signups` (the time
    and SHA-256 hashes of the two addresses: neither address itself; about a day of rows; service
    role only) and `record_volunteer_signup()`, which counts and records one sign-up at a time
    (`OB501`, `OB502` and `OB503` for the three limits). A sign-up whose email fails is deleted
    again. The network address is counted as for the classifieds (`clientNetwork()`, an IPv6
    address by its /64); without one (locally) there's no network limit. The form tells the
    visitor which limit stopped them;
  - the email says the volunteer's address is unchecked, and shows links in the note as plain text
    (`unlinkText()`). The function log never holds an address.
- **Tests.** `supabase/tests/volunteer_signups_test.sql` tests the limits and who can reach the
  table, and `volunteer_signups_race_test.sql` that two sign-ups at once can't both pass the site's
  limit. `lib/volunteer/*.test.ts` test the checks and the sending (mocked),
  `sanity/content/board.test.ts` and `volunteer-coordinator.test.ts` the reads,
  `components/blocks/*.test.tsx` the parts and `emails/volunteer-signup.test.ts` the email.
  `e2e/volunteer-signup.spec.ts` drives the page against the stand-in, the local stack and Mailpit:
  the board, the field errors, a sign-up whose email reaches the coordinator with the volunteer as
  the Reply-To, the keyboard and the hidden field. It waits out the 3 seconds, and deletes its own
  `volunteer_signups` rows and emails afterwards.

## Contact, privacy, terms and the 404 page

Backlog P-7. The footer of every page links to the three pages along its bottom
(`FOOTER_BOTTOM_LINKS` in `lib/site/navigation.ts`), and their addresses are in
`RESERVED_PAGE_SLUGS`, so no page in the Studio can take them.

- **Contact** (`app/(site)/contact/page.tsx`, `components/contact/contact-details.tsx`) shows the
  Society's email address, phone number, mailing address and social links. They're the footer's
  Site settings, read with the menus (`getSiteChrome()` through `<WithSiteChrome>`), so editors enter
  them once, and the page is prerendered. A change to them can take half an hour to show, as in the
  footer. Until one of the three ways to reach the Society is filled in, a box marked Placeholder
  holds their place (the e2e stand-in's settings have none). Every email's footer links here
  (decision 0005). There's no contact form: the scope names none.
- **The privacy policy and the terms of use** (`app/(site)/privacy/page.tsx`,
  `app/(site)/terms/page.tsx`) are kept in the code, with the Society's answers (decisions 0029,
  0033, 0034, 0041, 0043 and 0044). Approving legal text is Parker's (docs/HUMAN_GATES.md), so a
  wording change needs a decision first, and changes the page's "Last updated" date.
  - `<ForClientReview>` (`components/legal/legal-text.tsx`) marks the two parts of the terms that
    wait for the Society's lawyer: the refunds and "No guarantees". The marks go, with whatever the
    lawyer changes, once Parker reports the answer.
  - `<SocietyEmail>` (`components/legal/society-email.tsx`) is the address the policy gives for
    requests about someone's information: Site settings' email, never one in the code. While that's
    empty, the policy points to the Contact page.
  - The policy describes the site's data handling, so a change to that (analytics, a new form, a new
    service, how long something is kept) changes the policy in the same pull request.
- **The 404 page** (`components/layout/not-found-content.tsx`) says the page wasn't found and links
  to the main places, in the site's header and footer, with the title "Page not found".
  - `app/(site)/not-found.tsx` shows it for a `notFound()` in the site's routes: a page, post,
    event or listing that doesn't exist. Those pages stream, so the status is already 200 by then,
    and Next.js adds `noindex`. Their `generateMetadata` gives the title (`NOT_FOUND_TITLE`).
  - `app/not-found.tsx` shows it for an address no route answers (two parts or more, such as an old
    site's `/blog/2019/post`, or `/admin/no-such-screen`), with status 404. It renders outside
    `app/(site)/`, so it wraps itself in that group's layout.
  - `app/admin/not-found.tsx` is the admin screens' own: a `notFound()` there, such as a member's
    page for a member who doesn't exist, keeps the admin menu, says "Page not found" and links back
    to the member list. The member page's `generateMetadata` gives the title (`NOT_FOUND_TITLE`).
- **Tests.** `components/contact/contact-details.test.tsx`, `components/legal/legal-pages.test.tsx`
  and `components/layout/not-found-content.test.tsx` test the parts. `e2e/site-info-pages.spec.ts`
  follows the footer's links, checks Contact's placeholder and the review notices, both kinds of
  404 (status, title, `noindex`, header and footer), and the title of a post, event or listing that
  doesn't exist. `app/admin/members/[id]/page.test.ts` tests the member page's title, and
  `e2e/admin-member-payments.spec.ts` the admin's 404 for a member who doesn't exist (heading,
  title, admin menu). `e2e/accessibility.spec.ts` runs axe on all of them, and on Contact at twice
  the text size on a phone.

## Search engines, link previews and old addresses

Backlog P-7, part 2. What search engines and link previews read, and the redirects from the old
website's addresses.

- **Search engines are off until launch day**
  ([decision 0036](docs/decisions/0036-test-site-on-production-deploy.md)): before that, the
  production deploy is the test site. `welcomesSearchEngines()` in `lib/site/search-engines.ts` is
  true only on the production deploy, built with `SITE_URL` and with `ALLOW_SEARCH_ENGINES` set to
  `true`. Unset or `false` means off, and any other value stops the build. Whatever invites search
  engines asks it first. No page has a canonical link (`rel="canonical"`); one that gets one asks
  too, and `e2e/search-and-sharing.spec.ts` checks that none shows while search engines are out.
- **robots.txt** (`app/robots.ts`) lets search engines in once they're welcome. There it keeps
  them out of the pages behind a sign-in, the Studio, `/api/`, `/auth/`, `/files/`, the Join page's
  thank-you, and the calendar's months (`/events?month=`, whose ‹ › links never end); `/events` and
  each event's page stay open. It names the sitemap. Every other copy of the site, the develop
  deploy included, answers `Disallow: /`: its address stays out of search results (decision 0017),
  and crawlers don't use up Netlify's monthly allowance.
- **What the build keeps.** Netlify sets `CONTEXT` (`production` for `main`, `branch-deploy` for
  `develop`) only while it builds, not in the functions that render pages, so `next.config.ts`
  writes it into the build (`env.DEPLOY_CONTEXT`; Vercel's `VERCEL_ENV` on the fallback host),
  with `SITE_URL`'s origin (`env.SITE_ORIGIN`) and `ALLOW_SEARCH_ENGINES`
  (`env.SEARCH_ENGINES_ALLOWED`). (The blog's switch is written in the same way, as
  `env.BLOG_SHOWN`.) `buildInfo()` in `lib/env/server.ts` reads these three,
  and `publicOrigin()` (`lib/site/site-url.ts`) gives the site's address from them, or
  `http://localhost:3000`. So a prerendered page and a request-time render agree: with two
  addresses, a page carried two share images. Changing `SITE_URL` on Netlify needs a new deploy
  anyway. Emails still read `SITE_URL` when they're sent (`siteUrl()`). A deploy built without
  `SITE_URL`, such as the develop deploy today, points its share images at `localhost`, so its link
  previews show no picture.
- **sitemap.xml** (`app/sitemap.ts`, read at request time) lists the built-in pages
  (`BUILT_IN_PAGES` in `lib/site/navigation.ts`), then the Studio's pages, posts and events for
  everyone. `listPublicItems` reads as a visitor, from published documents only, with
  `visibility.audience == "everyone"`; each item's `access` is checked again, and a scheduled
  post waits for its time (`isPublished`). Members-only items and drafts are left out entirely,
  not just their text. So is the whole blog while it's hidden. Classified listings are left out
  too: each lasts 60 days, and `/classifieds` lists them. On the production deploy it's empty until search engines are welcome
  (`sitemapListsPages()`); any other copy lists its pages, so the end-to-end tests can check them.
- **Link previews.** `app/layout.tsx` sets the defaults: the description, the site's name, and the
  white logo on the site's blue as the share image (`app/opengraph-image.jpg`, 1200 x 630, made with sharp from the
  brand intake's white logo, decision 0014; its alt text in `opengraph-image.alt.txt`), as a large
  card. Each built-in page has its own description, and Next.js gives each page's title and
  description to the preview too. An event's photo and a post's cover photo replace the logo
  (`sharePhoto()` in `lib/site/share.ts`): Sanity's image CDN crops them to 1200 x 630 inside the
  editor's crop, around their focal point, as its own image builder fits a photo. Both photos are
  public even on members-only items. A Studio page's intro is its description. A page that sets
  `openGraph` replaces the whole of it, so it starts from `SHARE_DEFAULTS`.
- **Icons.** `app/favicon.ico` (48 px, an RGBA PNG inside: Next.js's build decodes only those) and
  `app/apple-icon.png` (180 px). Before them, a browser asking for `/favicon.ico` got the site's
  not-found page, from the Studio pages' route.
- **The redirects map** (`lib/site/redirects.ts`): the old site's addresses (`OLD_ADDRESSES`), each
  sent on to its new page by `redirects()` in `next.config.ts`, as permanent redirects (308)
  before any page, on Netlify and on Vercel alike. Letter case doesn't matter. Until the Society
  sends the old site's list (decision 0027), it holds placeholders: addresses a site like the old
  one often has (`/home`, `/contact-us`, `/membership`, `/calendar`, `/news`), sent to the built-in
  pages. Replace them with the real list. While the blog is hidden, an address that leads to it
  (`/news`) goes to the home page instead, with a temporary redirect (307), because browsers
  remember a permanent one. The file imports nothing, because `next.config.ts` loads
  it before the build. Each old address's first part is added to `RESERVED_PAGE_SLUGS`, so no
  Studio page can take an address that would only redirect. Addresses on another host, such as
  the old membership service's, can't be redirected from here. The map lists paths, never a domain,
  so it works on all of the Society's domains ("Hosting (Netlify)").
- **At launch** (op-rla): replace the redirect placeholders. Then set `SITE_URL` to the primary
  domain and `ALLOW_SEARCH_ENGINES` to `true` on Netlify before launch day's deploy, and check
  `/robots.txt` and `/sitemap.xml` ([launch runbook](docs/launch/launch-runbook.md), step 11.3).
- **Tests.** `app/robots.test.ts` (each kind of copy, and that the rules block exactly the private
  paths and the month links `calendarHref` makes), `app/sitemap.test.ts` (what's listed, that
  production's is empty until launch day, and the query against groq-js),
  `lib/site/search-engines.test.ts` (the rule, and what `next.config.ts` writes into the build),
  `lib/site/share.test.ts` and `lib/site/redirects.test.ts` (each old
  address is free, reserved, and leads to a real page, never to another old address).
  `e2e/search-and-sharing.spec.ts` reads `robots.txt`, `sitemap.xml` (and that it holds nothing
  members-only or unpublished), the icons, each redirect, each built-in page's own description,
  and the share tags of the home page, a Studio page and an event, in the page and in the HTML a
  link preview reads.

## Emails (React Email)

The app's own emails (backlog E-1) are [React Email](https://react.email) templates in `emails/`.
Sign-in emails belong to Supabase Auth (see [Sign-in](#sign-in-supabase-auth)).

| Template                    | Sent when                              | Sent by                                     |
| --------------------------- | -------------------------------------- | ------------------------------------------- |
| `welcome.tsx`               | Someone joins                          | Zeffy webhook (M-5)                         |
| `renewal-reminder.tsx`      | 30 days before a membership ends       | Daily email job (E-2)                       |
| `renewal-last-reminder.tsx` | 7 days before it ends                  | Daily email job (E-2)                       |
| `renewal-notice.tsx`        | 30 days before it renews by itself     | Daily email job (E-2)                       |
| `renewal-last-notice.tsx`   | 7 days before it renews by itself      | Daily email job (E-2)                       |
| `membership-lapsed.tsx`     | Once, 14 days after it ended           | Daily email job (E-2)                       |
| `renewal-failed.tsx`        | The same, for a member on auto-renew   | Daily email job (E-2)                       |
| `listing-approved.tsx`      | A moderator approves a listing         | Moderation (K-2)                            |
| `listing-rejected.tsx`      | A moderator rejects one, with a reason | Moderation (K-2)                            |
| `listing-expiring.tsx`      | 5 days before a listing expires        | Listing expiry (K-4)                        |
| `listing-message.tsx`       | Someone writes to a listing's poster   | The listing page's contact form (K-3)       |
| `volunteer-signup.tsx`      | Someone signs up to volunteer          | A page's volunteer form (P-5)               |
| `monthly-newsletter.tsx`    | Once a month, by the newsletter writer | MailerLite (the Monthly digest screen, E-4) |

Zeffy emails the receipt for every payment (decision 0007), so the site sends none: for a check
or cash payment recorded on the members screen (A-1), Zeffy's confirmation goes out once the
payment is in Zeffy (`send_confirmation_email`). Members on yearly auto-renew get the two renewal
notices instead of the reminders: their membership renews by itself, so the notices ask for nothing
and link to Zeffy, where members update their card or turn auto-renew off (M-6). Site settings'
**Zeffy sends renewal reminders** turns off both, for everyone, if the Society prefers Zeffy's own
reminders (decision 0007, [Daily jobs](#daily-jobs)). Zeffy's membership form sends those unless
they're turned off there, so the switch must be on exactly while they are, or members get both.
Each of the site's own emails is about the recipient's own membership or listing and promotes
nothing, so none has an unsubscribe link. The lapsed note says that the membership has ended and
how to renew, with no offers (decision 0013; a promotional email would also need the Society's
postal address and an opt-out). For a member on auto-renew it says that Zeffy couldn't take the
renewal payment, and its button goes to Zeffy, to update the card; one line below it, for a renewal
Zeffy has already cancelled, links to the Join page (decision 0021).

```bash
pnpm email:preview   # preview server at http://localhost:3030
```

The preview shows each template with its sample props (`PreviewProps`), at desktop and phone
width, as HTML and as plain text, and reloads as you edit. It also sends the rendered sample to
React Email's spam checker at react.email, one more reason the sample props stay synthetic: never
put real member data in them. Don't use the preview's **Send** button: it emails whatever address is
typed through React Email's own service, outside Resend's test mode, which could reach a real
person (`CLAUDE.md`: never email real people). To see an email arrive, send it locally, where it
lands in Mailpit (see "Sending" below).

- **Templates** get everything they show as props, so they never fetch anything or read the
  environment. Each file's default export is the component, with a `subject` function and
  `PreviewProps` attached. The layout (`emails/_components/layout.tsx`: a header with the logo, a
  card for the content, a footer) and the pieces in `emails/_components/ui.tsx` are shared, for the
  later templates to reuse. The preview lists every `.tsx` file in `emails/` except those in
  folders that start with `_`.
- **Sending.** `renderEmail(template, props)` (`emails/render.ts`) returns the subject, the HTML and
  the plain-text version, and the sender that `getEmailSender()` (`lib/email/send.ts`) returns
  sends them. It works in Route Handlers. Links in an email must be absolute, so every template
  takes the site's address as `siteUrl` (the `SITE_URL` setting). The sender's address isn't in the
  templates: every email leaves from `EMAIL_FROM` with the name "Ozark Blues Society" (decision
  0005: `noreply@mail.<primary domain>`, `onboarding@resend.dev` in test mode). With
  `RESEND_API_KEY` set, emails go through Resend, with an idempotency key when the caller gives one
  (Resend then delivers a repeat of it within 24 hours only once). Without it, they go to Mailpit at
  `MAILPIT_URL` (in `.env.example`), next to the sign-in emails, and never leave the machine;
  `MAILPIT_URL` must be a local address. Nothing in `emails/` sends email; the backlog items in the
  table above do.
- **Links.** The renewal emails link to the Join page, where members renew (M-4). The listing
  emails link to My listings and the classifieds, at `MY_LISTINGS_PATH` (`/account/listings`, K-4)
  and `CLASSIFIEDS_PATH` (`/classifieds`, K-3) in `lib/site/navigation.ts`, which K-3 and K-4 build.
- **Brand.** Email clients can't read the site's CSS variables, so `emails/_lib/theme.ts` copies
  the token values. A unit test fails when a copy no longer matches `app/globals.css`, or when a
  color pair the emails use falls below WCAG AA. Most email clients don't load web fonts (and
  loading them from Google would tell Google who opened an email), so headings fall back to
  Georgia and text to Arial. Like the site, the emails are dark (decision 0042), and they say so to
  the email app (`color-scheme`). The Supabase Auth emails use the same colors, which a unit test
  checks too.
- **Logo.** The header shows the Society's logo (decision 0014), `public/email/obs-logo.png`, which
  the site serves at `/email/obs-logo.png`. Emails load it from `SITE_URL`, so it shows only once
  the site runs at that address (locally and in tests, that's the local one), and emails already
  sent keep loading it from there: never move or rename the file. It's the site header's white
  logo with the header's blue filled in behind it, because email apps that invert colors in dark
  mode, dark backgrounds included (Gmail on iPhone, for one), would make a transparent white logo
  vanish ("Changing the brand" in `docs/design/tokens.md` says how to remake it). The Society's
  name is set in text beside it, since many email apps hold back images until the reader allows
  them and the alt text doesn't fit the logo's box; screen readers get the name once, from the alt
  text. The Supabase Auth emails in `supabase/templates/` copy the same header, with
  `{{ .SiteURL }}` as the address.
- **Data.** Dates show in Central Time (`SOCIETY_TIME_ZONE`), amounts are in cents (Stripe's unit),
  and level names come from `MEMBERSHIP_LEVELS` (`sanity/schemas/options.ts`). The welcome email's
  benefits are the site settings' benefits table rows for the member's level. Listing titles and
  moderators' notes appear as their authors wrote them, as text (never markup); each line of a note
  becomes a paragraph.
- **Footer.** It says why the email was sent. Replies to a no-reply address go nowhere, so it
  links to the contact page (`/contact`, backlog P-7) instead.
- **Tests.** `emails/welcome.test.ts`, `emails/renewal.test.ts` (the reminders, the notices and both
  lapsed notes), `emails/listing.test.ts` and `emails/monthly-newsletter.test.ts`
  render each template. `emails/templates.test.ts` checks every template it finds (one title, the
  language, absolute links, images from the site, token colors only, a plain-text version with no
  gaps), so it covers a new template without changes; a newsletter must be listed in its
  `NEWSLETTERS`. `emails/_components/layout.test.tsx` checks the header, the logo file, and the
  Auth emails' copy of the header. `e2e/emails.spec.ts` loads each email in the browser at desktop
  and 390px width, with the logo from the site.

### The monthly newsletter

The digest is made of blog posts, so its screen is hidden with the blog
([decision 0041](docs/decisions/0041-board-prelaunch-feedback.md)): meanwhile the Society writes its
newsletters in MailerLite's own editor. This is how it works while the blog is shown.

Once a month the newsletter writer (an editor or administrator) makes the newsletter on the
**Monthly digest** screen, `/admin/digest` (backlog E-4; steps for volunteers in
[`docs/volunteer-guide/monthly-digest.md`](docs/volunteer-guide/monthly-digest.md)). The site
doesn't send it: the writer copies its HTML and pastes it into MailerLite's custom HTML editor, and
MailerLite sends it to the mailing list, which has people who aren't members.

- **Posts.** The month's blog posts marked "Include in the monthly email digest", published in that
  month on the Society's calendar and up to now, latest first (`lib/newsletter/digest.ts`). They're
  read with `listPublicItems`, as a visitor sees them, so a members-only post comes with its
  headline and a link to sign in or join, never its summary, whoever makes the digest.
- **Template.** `emails/monthly-newsletter.tsx`, in the same layout as the site's emails, with a
  footer of its own: MailerLite's link variables `{$unsubscribe}` and `{$url}` (the web version),
  which MailerLite fills in for each subscriber, and the mailing address from Site settings, which
  MailerLite's terms ask for. Until the address is there, the footer shows a placeholder and the
  screen warns. The screen reads the address on every visit, uncached, from Sanity's API
  (`sanity/content/mailing-address.ts`), so it shows as soon as it's published; the site's footer
  reads it through `getSiteChrome`'s cache, which can take half an hour. The preheader is in
  the HTML, where MailerLite's custom HTML editor expects it. A
  busy month stays far below the 102 KB at which Gmail clips an email (a test checks 20 posts).
- **The screen** checks the role, lists the month's posts, shows the newsletter in a sandboxed
  frame and copies its HTML to the clipboard. Every MailerLite plan has the custom HTML editor
  (pricing page, checked 2026-11-26). The newsletter needs no MailerLite API key: the site sends
  MailerLite nothing for it. It can go to the mailing list or to the member groups the site keeps
  in MailerLite ([below](#mailerlite-member-groups)).

## Daily jobs

Once a day, at 13:00 UTC (7 AM in the Ozarks in winter, 8 AM in summer), Netlify runs the scheduled
function `netlify/functions/daily-jobs.mts`, on the production deploy only. It calls
`POST /api/cron/daily` (`app/api/cron/daily/route.ts`) with the secret `CRON_SECRET`, and the route
runs `runDailyJobs()` (`lib/jobs/daily.ts`). Why Netlify, and the options it was chosen over:
[decision 0006](docs/decisions/0006-daily-jobs-netlify-scheduled-function.md). Each run first
reconciles the Zeffy membership payments, once `ZEFFY_API_KEY` is set (backlog M-5,
[Zeffy (payments)](#zeffy-payments)), then:

1. **Updates the statuses.** `refresh_membership_statuses(now)` sets each `profiles.status` from
   `expires_at`: `lapsed` from the moment it passes (there's no grace period, board decisions §4),
   `expiring` when the membership ends within 30 days, `active` otherwise. Members on yearly
   auto-renew show as expiring too, until Zeffy renews them and the renewal payment is recorded.
2. **Sends the membership emails due.** It reads Site settings' **Zeffy sends renewal reminders**
   from Sanity (`sanity/content/renewal-reminders.ts`: published, from the API rather than the CDN,
   3 seconds at most). Then `due_membership_emails(now, renewal_reminders)` lists the first renewal
   reminder (30 days before a membership ends) and the last one (7 days before), unless the setting
   is on (decision 0007: Zeffy's reminders replace ours, so members don't get both), and the lapsed
   note (14 days after) either way. A member on yearly auto-renew gets a notice in place of each
   reminder (`emails/renewal-notice.tsx`, `emails/renewal-last-notice.tsx`): the membership renews
   by itself on that date, with My Account's "Manage payment or auto-renew" link to Zeffy, and
   nothing asks them to pay. Their lapsed note is `emails/renewal-failed.tsx`, which sends them to
   Zeffy to update their card (decision 0021). Neither a reminder to pay nor a lapsed note is due
   while a payment of the member's waits on the review list (an open `unmatched` or `unmapped_rate`
   flag that names them, paid in the six months before the membership ends or after that): they've
   paid, and staff have to apply it. The notices ask for nothing, so they go out anyway. If staff
   close the flag without applying it, the next run sends what's due that day. If the setting can't
   be read, the reminders wait for the next run (they stay due for days, see below) while the lapsed
   notes go. The job claims each email in `membership_emails`, which holds one email of each kind per
   member and membership end (both versions of an email are claimed under the same kind), then
   renders it, sends it and records the email service's id.
3. **Deletes former members' records 5 years after their membership ended** (decision 0033,
   `lib/jobs/former-members.ts`). `former_members_to_delete(now)` lists the members due, counting
   as the ClubExpress import does (`recordLimit()` in `scripts/import/plan.mts`): a membership that
   ended on May 31, 2022 is kept through May 31, 2027 and goes on June 1, and one that ended on
   February 29 counts from February 28. It leaves alone an account that never had a membership, one
   with a staff role, and a member with a payment on the review list, which may turn out to renew
   them. `delete_former_member(id, now)` then deletes one member at a time, all or nothing: their
   payments, their account in Supabase Auth with everything that hangs on it (profile, listings,
   gig submissions and so on) and Auth's log of it, which has their address. In the same
   transaction it notes the account in `gig_sender_removals`. Step 4 deletes their listings'
   photos, and step 5 takes them out of MailerLite's member groups. They stay a newsletter
   subscriber there, and Zeffy keeps its own records (decision 0029). Decision 0034 adds two more:
   - `delete_payments_without_member(now)` deletes the payments with no member (closed as unmatched
     on Payment review, or whose member's account was deleted by hand) 5 years after they were
     paid, counting the same way, unless they still wait on the review list.
   - Then the job takes each noted member's name off the gigs they sent, up to 50 members a run
     (`sanity/content/gig-senders.ts`): "Submitted by" (`submittedBy`, with their name, account id
     and any venue they direct) comes off every copy Sanity has of each event whose
     `submittedBy.profileId` is theirs (draft, published document, versions in a release), in one
     transaction, and the note goes once nothing names them. The events stay. This uses
     `SANITY_API_WRITE_TOKEN`, as member gig submissions do; without it the notes wait. A version in
     a scheduled release can't be changed, so a member with one waits until the release is
     published or unscheduled.
4. **Takes down the classifieds listings whose 60 days are over, reminds posters, and deletes old
   listings** (backlog K-4, `lib/jobs/listings.ts`). `expire_listings(now)` marks each live listing
   whose `expires_at` has passed as `expired`, keeping its dates. Visitors stop seeing a listing at
   `expires_at` anyway, so this only brings the status in line, for the poster and the moderators.
   `due_listing_reminders(now)` lists the live listings that come down within 5 days, and the job
   claims each reminder in `listing_reminders` (one per listing and `expires_at`), then sends the
   listing-expiring email, whose button opens My listings at that listing
   (`/account/listings?renew=<listing id>`). `delete_expired_listings(now)` deletes the listings
   that came down 30 days ago or more (decision 0029: the privacy policy says so) and notes their
   photos in `listing_photo_deletions`. The job then deletes those photos through the Storage API,
   since SQL can't, up to 50 a run, and their notes. Rejected and pending listings stay until their
   posters remove them, or until step 3 deletes the poster's account.
5. **Syncs the member groups in MailerLite**, with the statuses just updated, once
   `MAILERLITE_API_KEY` is set ([MailerLite member groups](#mailerlite-member-groups)).

The membership functions are in `supabase/migrations/20261126143035_membership_emails.sql`, with
the rules spelled out at the top; `20261126163935_membership_status_from_row.sql` replaced the
refresh with one that works each status out from the row it updates,
`20261130165800_renewal_reminders_setting.sql` replaced `due_membership_emails` with one that
includes members on auto-renew and takes the setting. Then
`20261204023700_lapsed_note_waits_for_review.sql` made it look at the review list for the lapsed
note, and `20261204050700_reminders_wait_for_review.sql` for the reminders too. The deletion of
former members' records is in `20261221233000_delete_former_members.sql`, and decision 0034's
additions in `20261222020000_five_year_deletion_details.sql`. The listing functions are
in `supabase/migrations/20261127221430_listing_expiry.sql` and
`20261221213500_delete_expired_listings.sql`. Both kinds of email are claimed, sent and recorded the
same way (`lib/jobs/claimed-emails.ts`). Days count on the Society's calendar, in Central Time. How
the job behaves:

- **Nothing goes out twice.** A second run the same day, or two runs at once, find every email
  claimed. Netlify's **Run now** button is safe.
- **A renewal during a run stands.** A member renewed while the refresh is running (by the Zeffy
  webhook, once it's built) keeps the status of their new expiry date, and a listing renewed while
  the job takes listings down or deletes old ones stays live: each checks the renewed row again. So
  does the deletion of a former member's records, which waits for a payment that is being recorded
  and then leaves them alone if it renewed them or went to the review list.
- **Failures are retried.** An email that fails loses its claim, so the next run sends it. Each email
  stays due for a few days after its day (the first reminder until 8 days before, the last until
  the membership ends, the lapsed note until 20 days after, a listing's reminder until it comes
  down), so a missed run catches up, and nothing older is ever sent. A photo Storage couldn't delete
  keeps its note, so the next run tries it again, and so does a name Sanity didn't take off a
  member's gigs. A former member whose deletion fails keeps everything, payments included, and is
  due again the next day.
- **It stops in time.** Netlify allows a scheduled function 30 seconds, and the function waits 28 of
  them for the route's answer. So a run starts no email after 15 seconds (sending one can take 10
  more), membership emails first, then listing reminders; the next run sends the rest. Nor does it
  start deleting a former member's records, taking a name off gigs or deleting a photo after that.
- **The answer is a summary**, with counts and no addresses: statuses moved, emails sent of each
  kind, failed, claimed by another run, left for the next run, the renewal reminders setting as the
  run read it, former members' records deleted, failed and left for the next run, payments with no
  member deleted, names taken off gigs (or "off" without the write token), listings taken down,
  listings and photos deleted, listing reminders, and the errors (with profile and listing ids).
  The route answers 500 if anything failed, so it shows in Netlify's log; both functions log the
  summary.
- **Only server code reaches it.** `membership_emails`, `listing_reminders`,
  `listing_photo_deletions`, `gig_sender_removals` and the eight functions are for the service
  role: members and visitors can't read the claims or notes, list who is due or call the functions.

**Turning it on in production** is a human gate (production settings, and emails to real members;
renewal emails are Launch 2, decision 0002). In Netlify's environment variables:

| Variable              | Value                                                              |
| --------------------- | ------------------------------------------------------------------ |
| `CRON_SECRET`         | A long random secret, such as the output of `openssl rand -hex 32` |
| `SUPABASE_SECRET_KEY` | The Supabase project's secret key (Project Settings → API Keys)    |
| `SITE_URL`            | `https://<primary domain>`                                         |
| `EMAIL_FROM`          | `noreply@mail.<primary domain>` (decision 0005)                    |
| `RESEND_API_KEY`      | A Resend API key with sending access                               |
| `MAILERLITE_API_KEY`  | Optional: turns on the MailerLite group sync (below)               |

Without `CRON_SECRET`, the function logs "The daily jobs are off" and does nothing. Deleted
members' names come off their gigs with `SANITY_API_WRITE_TOKEN`, which member gig submissions
already need ([Member gig submissions](#member-gig-submissions)). Who sends the
renewal reminders isn't an environment variable: it's Site settings' **Zeffy sends renewal
reminders**, off unless an editor turns it on, which the route reads with the site's own Sanity
settings. Before setting `CRON_SECRET`, open the Zeffy membership form's **Set up automated
communications**: with the switch off, its two yearly renewal reminders must be off too, or members
who paid on Zeffy get both (docs/volunteer-guide/membership-emails.md).

**Running it locally.** In `.env.local`, set `SUPABASE_SECRET_KEY` to the local secret key
(`supabase status` prints it as `SECRET_KEY`) and `CRON_SECRET` to any value, say `local-secret`.
Restart `pnpm dev`, then send the same secret from your shell:

```bash
export CRON_SECRET=local-secret   # the value in .env.local
curl -X POST -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/daily
```

The emails land in Mailpit. This runs on the real clock across every member and listing in the
local database: it updates the fixture members' statuses and claims their emails, takes down the
fixture listings whose 60 days are over and reminds their posters (the fixture "Vocalist available
for weekend gigs" ends 4 days after the seed is loaded), so a second try sends nothing until
`supabase db reset`. On a seed more than a day old, the new statuses can fail
`supabase/tests/seed_test.sql` until that reset, and on one more than two weeks old the seed's
expired listings are deleted, so don't run it against a database others are using.

**Tests.** `supabase/tests/membership_emails_test.sql` tests the rules with a fake clock in June
2031 (each boundary, Central Time's midnight, auto-renew, the setting, payments on the review list,
claims, who can reach what). `supabase/tests/membership_status_race_test.sql` runs a renewal and the
refresh in two sessions, through dblink in a throwaway database, and checks that the renewal keeps
its status. `supabase/tests/listing_expiry_test.sql` tests the listing rules the same way, with a
clock in June 2001 (each boundary, Central Time's midnight, claims, who can reach what), and
`listing_deletion_test.sql` which listings are deleted, when, and what goes with them.
`former_member_deletion_test.sql` does the same for former members' records (with the note for
their gigs), `payments_without_member_test.sql` for the payments with no member, and
`former_member_deletion_race_test.sql` runs a deletion and a payment for the same member at once, in
two sessions. `scripts/import/plan.test.ts` checks that the import and the deletion count the same 5
years. `lib/jobs/daily.test.ts` tests a run (claims, retries, the deadline, failures) with a fake
clock and store, `lib/jobs/former-members.test.ts` the deletion of former members' records and
`lib/jobs/listings.test.ts` the classifieds step. `e2e/daily-jobs.spec.ts` runs the jobs against the
local database and Mailpit with clocks from 2000 to 2003, when only the members and listings it
creates are due (emails to members on auto-renew, the setting on and then off again, payments on the
review list, a photo deleted a run late because Storage couldn't be reached, a former member's
account, payments, photo, MailerLite groups and name on their gigs in the Sanity stand-in, and
payments with no member), and checks the route refuses requests without the secret.
`lib/email/send.test.ts`, `lib/jobs/membership-store.test.ts`,
`lib/jobs/former-member-store.test.ts`, `sanity/content/gig-senders.test.ts`,
`lib/jobs/listing-store.test.ts`, `sanity/content/renewal-reminders.test.ts`,
`lib/jobs/daily-jobs-function.test.ts` and
`app/api/cron/daily/route.test.ts` cover the rest.

## MailerLite member groups

The site keeps six groups in the Society's MailerLite account in step with the members' profiles
(backlog E-3, `lib/mailerlite/sync.ts`), so the newsletter writer can send a campaign to the members
who need it. Steps for volunteers:
[`docs/volunteer-guide/mailerlite-groups.md`](docs/volunteer-guide/mailerlite-groups.md).

| Group                         | Who's in it                                                        |
| ----------------------------- | ------------------------------------------------------------------ |
| `Website: Active members`     | Members whose membership ends more than 30 days from now           |
| `Website: Expiring members`   | Members whose membership ends within 30 days (auto-renew ones too) |
| `Website: Lapsed members`     | Members whose membership has ended                                 |
| `Website: Individual members` | Individual members whose membership hasn't ended                   |
| `Website: Artist members`     | Artist members whose membership hasn't ended                       |
| `Website: Sponsor members`    | Sponsor members whose membership hasn't ended                      |

A member is in their status's group and, until their membership lapses, their level's group. A
profile with no level or status (never paid) isn't sent to MailerLite. The first time the sync adds
a member, it also puts them in the two lists people choose for themselves, `Newsletter` and
`Event announcements`, unless their membership has already lapsed (see
[Newsletter signup and email switches](#newsletter-signup-and-email-switches)).

- **When.** Every night, as the last step of the daily jobs, once the statuses are up to date. And
  after a change: server code that changes a membership, an address or a name (the Zeffy webhook,
  recording a payment, the importer, the profile form, as they're built) calls
  `syncMembersToMailerLite([profileId])` (`lib/mailerlite/on-change.ts`) inside `after()`, once the
  change is saved.
- **Only what changed.** `mailerlite_subscribers`
  (`supabase/migrations/20261126193121_mailerlite_subscribers.sql`) records what MailerLite was last
  given for each member: the subscriber's MailerLite id, address, name and member groups. A run
  compares that with the profiles and calls MailerLite only for the members whose groups, address
  or name changed, so a quiet night costs one request (listing the groups), and running it again
  changes nothing.
- **One run per member at a time.** A run takes a member before working on them
  (`claim_mailerlite_member`, a lease of a minute) and lets go as it records what it did
  (`finish_mailerlite_member`). That statement reads the profile again, so a change made meanwhile
  is synced by the same run, which goes round again, or by whoever made it, once the member is
  free.
- **The six groups are the site's; the rest is MailerLite's.** The sync adds and removes members
  of these groups and sets the subscriber's address and name (MailerLite's `name` and `last_name`
  fields). Apart from a member's first upsert, which also holds the two lists, it never touches
  another group. Someone who stops being a member (a refund, a deleted account) leaves the six
  groups and stays in MailerLite.
- **Members are added as active subscribers, with no confirmation email**
  ([decision 0019](docs/decisions/0019-members-skip-mailerlite-confirmation.md)): they gave the
  Society their address when they joined. To add a member, the sync looks their address up first.
  A new subscriber, or one who hasn't confirmed their address yet (after using the signup box, say),
  is upserted with `status: "active"`, which MailerLite applies at once: the account's double opt-in,
  which the signup box needs, only covers requests without a status. Someone who unsubscribed, bounced
  or marked a campaign as spam stays that way: the sync sends them no status and adds them to the
  groups one at a time, never to the lists. It sends no other status.
- **A new address** is set on the same MailerLite subscriber, who keeps their status. If MailerLite
  refuses (another subscriber has the address, or this one's address already changed this month),
  the old subscriber leaves the groups and the member is added under the new address.
- **A first sync that stops partway is tidied up.** It can stop after MailerLite applied some of it
  (the answer came after the client's 10 seconds, or the run's time ran out between two requests),
  and then nothing records which member groups the subscriber is in: the member's record has no
  subscriber. The next run to reach them looks them up as usual and, if MailerLite has them, takes
  them out of every member group they don't belong in now (MailerLite answers 404 for a group
  they aren't in), or out of all six if they're no longer a member. It does the same for a
  subscriber it falls back to: one that has the new address MailerLite wouldn't move, or one under
  the address of a subscriber deleted in MailerLite. A first sync that wasn't interrupted takes
  no extra request.
- **Missing groups are made.** Each run finds the groups by name and makes any that's missing, so a
  deleted group comes back with its members. A renamed group is no longer the site's.
- **It stops in time.** The sync shares the daily run's 15 seconds and starts no request after
  them, or once MailerLite answers 429 (it allows 120 requests a minute); the next run carries on.
  A sync after a change gets 10 seconds. Adding a member takes two requests (the look-up and the
  upsert) and a change of status two or three, so the first run with a few hundred members takes
  several runs: press **Run now** on the daily jobs' function a few times, or let the nights do it.
- **The daily summary** says what it did under `mailerLite` (members synced, removed, left to
  another run, left for the next run, failed), or `"off"`. Its errors, with profile ids and never
  addresses, make the route answer 500.

**Off until `MAILERLITE_API_KEY` is set**, with the newsletter signup and the email switches. Turning
it on in production is a human gate (a production setting that sends real members' names and
addresses to MailerLite). Before setting it, do the MailerLite steps under
[Newsletter signup and email switches](#newsletter-signup-and-email-switches) too. In MailerLite, open
**Integrations**, choose **MailerLite API** and select **Generate new token**, named for instance
"Website group sync - production"; set it in Netlify's environment variables as
`MAILERLITE_API_KEY`. The next daily run makes the groups and adds every member with a membership,
lapsed ones included. Adding someone to a group emails nobody; a campaign or an automation does.
Leave the key empty locally and in CI: the tests use a stand-in for MailerLite's API
(`lib/mailerlite/fake-api.ts`), and a local run would put the synthetic fixture members into a real
account.

**Tests.** `lib/mailerlite/sync.test.ts` runs the sync against the stand-in API (the groups, moves,
removals, members added as active and unsubscribed people left alone, the lists on a member's first
time only, new addresses, subscribers and groups deleted in MailerLite, a first sync that stopped
partway, a member another run has, the deadline, 429 and errors). `lib/mailerlite/client.test.ts`
checks the requests and answers, `supabase/tests/mailerlite_subscribers_test.sql` the records, the
lease and who can reach them, and `e2e/mailerlite-sync.spec.ts` runs the sync against the local
database with the stand-in API, for the members it creates only.

## Newsletter signup and email switches

People choose two kinds of email from the Society, each a group in its MailerLite account
(decisions 0015 and 0016, `lib/mailerlite/topics.ts`):

| Group                 | What goes to it                        | Who's in it                                    |
| --------------------- | -------------------------------------- | ---------------------------------------------- |
| `Newsletter`          | The monthly newsletter                 | People who signed up on the home page; members |
| `Event announcements` | Shows and events, as they're announced | Members                                        |

**MailerLite is the only record.** The site stores no choice of its own: My Account reads the
member's state from MailerLite each time and changes it there, so the switches, MailerLite's
unsubscribe link and whatever volunteers change in MailerLite always agree. Each campaign goes to
its list's group, which the newsletter writer's guide says
([`docs/volunteer-guide/monthly-digest.md`](docs/volunteer-guide/monthly-digest.md),
[`docs/volunteer-guide/mailerlite-groups.md`](docs/volunteer-guide/mailerlite-groups.md)). The site
finds both groups by name and makes one that's missing when it has someone to put in it.

- **The signup box** ("Get our newsletter", `components/newsletter/`) is on the home page, below About
  ([decision 0041](docs/decisions/0041-board-prelaunch-feedback.md)), and ends the blog's list while
  the blog is shown. Its Server Function (`lib/newsletter/signup.ts`) adds the address to `Newsletter`
  through the site's server: no MailerLite script on the page. A new address gets MailerLite's
  double opt-in: MailerLite emails a link to confirm, and the newsletter reaches them once they do.
  An address MailerLite has already joins the group as it is, as with MailerLite's own forms.
  Anyone can type any address, so the box never brings back someone who unsubscribed, bounced or
  marked a campaign as spam (MailerLite refuses that, 422). Every address gets the same answer, so
  the box doesn't tell who's on the list.
- **Limits against scripts** (security review finding F6). Each new address makes MailerLite email
  someone in the Society's name, and MailerLite's 120 requests a minute are shared with the member
  group sync, so the box has the classifieds' checks (decision 0009), with no third party. A
  signup one of them stops gets the same answer as one that goes on, and goes no further:
  - a hidden field (`website`) that people never see and scripts fill in;
  - a signup goes on only 3 seconds or more after the page was made. The box gets its Server
    Function from `newsletterSignupAction()`, which closes over that moment; Next.js encrypts what
    a Server Function closes over, so nobody can send a time of their own;
  - in a day, 1 signup per email address, 5 per network address and 100 for the whole site, so a
    script spread over many addresses stops too.
    `supabase/migrations/20261130110000_newsletter_signups.sql` adds `newsletter_signups` (the time
    and SHA-256 hashes of the two addresses: neither address itself; about a day of rows; service
    role only) and `record_newsletter_signup()`, which counts and records one signup at a time. A
    signup MailerLite fails to take is deleted again, so the person can try again. The network
    address is Netlify's `x-nf-client-connection-ip`, counted as for the classifieds (an IPv6
    address by its /64; `lib/site/client-address.ts`); without one (locally) there's no network
    limit;
  - the function log says which check stopped a signup, with the limit, never the address. The
    site's limit logs a warning: signups past it are lost for the rest of the day.
- **Members are on both lists to start with.** The first time the member group sync adds a member
  to MailerLite, its upsert puts them in both groups too, unless their membership has already
  lapsed (the box says "Members get it automatically"). It adds members as active subscribers, with
  no confirmation email (decision 0019), so the lists reach them at once. After that the groups are
  the member's: the sync never puts anyone back. A member added again later (a deleted MailerLite
  subscriber, or a new address MailerLite wouldn't move) keeps that subscriber's own lists. Someone
  who unsubscribed, bounced or marked a campaign as spam isn't put on the lists.
- **The switches on My Account** (`app/(site)/account/email-choices-card.tsx` and
  `email-choices-form.tsx`, Server Function in `lib/account/email-choices-actions.ts`) show a list
  as on when MailerLite has the member in its group and sends them campaigns. A member who hasn't
  confirmed their address, unsubscribed, bounced or marked a campaign as spam sees both off, with a
  note. The member is found by the subscriber id the sync recorded (`mailerlite_subscribers`, read
  with the service role for the signed-in member's own row), then by their sign-in address, since
  members can change their address in MailerLite's preference center. Saving puts them in the
  groups they chose and takes them out of the others. Choosing any list makes them an active
  subscriber: a new one is added as active, with no confirmation email, and one who unsubscribed,
  bounced or marked a campaign as spam is resubscribed. Choosing a list on their own account is
  the person asking, the one case MailerLite allows a resubscribe in. Choosing neither changes
  nothing else, so campaigns to the member groups, which are about the membership, still reach
  them. Emails about the member's own membership or listing have no switch.
- **Signing in has to prove the address.** The switches trust the session: that's what lets a
  member subscribe or resubscribe without a confirmation email. A session proves its address
  because nobody can make an account through Supabase Auth's API: see **No sign-ups** under
  [Sign-in](#sign-in-supabase-auth), which also gives the production setting.
- **Hidden until `MAILERLITE_API_KEY` is set.** Both read the key at request time, never when the
  site is built. Without it the home page has no box, and no gap where it goes.

**To try them on your own machine**, with the local database running and `SUPABASE_SECRET_KEY` in
`.env.local`, start the tests' stand-in for MailerLite, then the site with the stand-in's made-up key.
Nothing leaves your machine:

```bash
node e2e/support/mailerlite-stand-in.mts   # leave it running, and start the site in a second terminal
MAILERLITE_API_KEY=fake-mailerlite-api-key MAILERLITE_API_URL_STAND_IN=http://127.0.0.1:3500 pnpm dev
```

Then `curl 'http://127.0.0.1:3500/stand-in/subscriber?email=you@example.org'` shows what MailerLite
would have for an address you signed up.

**Before setting the key in production** (a human gate, with the group sync above):

1. In MailerLite, open **Account settings**, then **Subscribe settings**, and turn on **Double
   opt-in for API and integrations** (MailerLite's help: "How to use double opt-in when collecting
   subscribers"). Without it, the box adds new addresses as active, with no confirmation. Members
   aren't asked either way: the member group sync adds them as active (decision 0019). Edit the
   confirmation email there, so it comes from the Society.
2. When the old mailing list is imported into MailerLite (data migration), import it into the
   `Newsletter` group, and the people who unsubscribed from it as unsubscribed. People on it stay on
   the newsletter that way, and the member group sync leaves alone those who left. It has to be there
   before the ClubExpress import ([launch runbook](docs/launch/launch-runbook.md), section 15.1).
3. Before the key is set, check that MailerLite adds a subscriber sent as active without asking
   them to confirm, despite step 1, as its API documentation says. Otherwise the first runs would
   email every member a confirmation link. With the new token in `TOKEN`, and an address of your
   own that MailerLite doesn't have in place of `you@example.org`:

   ```bash
   curl -X POST https://connect.mailerlite.com/api/subscribers \
     -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
     -d '{"email": "you@example.org", "status": "active"}'
   ```

   The answer should say `"status":"active"`, and no confirmation email should arrive. Then delete
   that subscriber in MailerLite. If it says `unconfirmed`, don't set the key.

4. Once the key is set, check the rest of the live API once: sign up in the home page's newsletter box
   with another address of your own and confirm it, then switch Monthly newsletter off and on in My
   Account (as a member) and watch the subscriber's groups in MailerLite. Use an address MailerLite
   has never had: it sends no confirmation email to an active subscriber, or to an address deleted
   there. The site reads a subscriber's groups from MailerLite's "fetch a subscriber" answer (asked
   with `include=groups`), which the documentation shows only in examples.

**Tests.** `lib/mailerlite/topics.test.ts` runs the box and the switches against the stand-in API
(statuses, groups made, the subscriber id first, resubscribes only for members). The Server
Functions and components have their own tests (`lib/newsletter/signup.test.ts`: the box's checks).
`supabase/tests/newsletter_signups_test.sql` tests the limits and who can reach the table, and
`newsletter_signups_race_test.sql` that two signups at once can't both pass the site's limit. In the
end-to-end tests, Playwright starts a MailerLite stand-in (`e2e/support/mailerlite-stand-in.mts`,
the same stand-in API, with double opt-in) and gives the app its made-up key and address
(`MAILERLITE_API_URL_STAND_IN`, loopback only), so the box and the switches show:
`e2e/newsletter-signup.spec.ts` and `e2e/email-choices.spec.ts` drive them, and a member's first
sync after a change of name, and read the result from the stand-in. Nothing reaches MailerLite. The
signup tests wait out the 3 seconds, one signs the same address up twice, and each deletes its own
`newsletter_signups` rows afterwards, so runs on a long-lived local stack never reach the site's
limit.

## Zeffy (payments)

Zeffy takes the Society's payments: memberships, tickets and donations
([decision 0007](docs/decisions/0007-zeffy-payments.md)). Supabase stays the source of truth for who
is a member and until when; [architecture](docs/spec/architecture.md) ("Zeffy → Supabase") says how
payments become memberships (M-5).

- **The client** (`lib/zeffy/client.ts`, server-only) covers what the site needs from Zeffy's Public
  API v1: list and get payments, record an offline payment (check or cash, A-1), upsert a contact
  (Z-4), find contacts by address (Z-5), and list and get campaigns (Z-1 to Z-3).
  `getZeffyClient()` returns null until
  `ZEFFY_API_KEY` is set. The client sends the key as a bearer token, follows `next_cursor` through
  a list (100 records a page, 20 pages unless told otherwise), and waits out a 429's `Retry-After`
  up to three times, never past a `deadline` the caller gives it (Zeffy allows 100 requests a
  minute and 20 a second). Zeffy's error envelope becomes a `ZeffyError` with its `status`, `code`
  and `param`. Writes fail with 403 `organization_not_verified` until the Society finishes Zeffy's
  Stripe verification. The error's message leaves out Zeffy's own, which can repeat an address:
  `zeffyMessage` has that, for an administrator's screen, not for logs.
- **Contacts** (Z-4, `lib/zeffy/contacts.ts`). When a member changes their name or phone on My
  Account, `saveProfile` calls `upsertZeffyContact()` inside `after()`: one `PUT /api/v1/contacts`,
  found by `profiles.email`, with the first and last name and the phone. A field the profile
  doesn't have is left out, so Zeffy keeps what it got from a ticket or a donation; one the member
  just emptied goes as null, which clears it. The address is never sent (profiles hold none). It
  does nothing while `ZEFFY_API_KEY` is unset, gives up on a 429 that asks for more than 10
  seconds, never throws, and logs a failure with the profile id, never the address; the member's
  next change sends their details again (a removal is sent only once). For a member whose account
  a membership payment made (M-5), the webhook's event run (`lib/zeffy/run-events.ts`) and the
  review list's Process again call it too, with the buyer's name and their address as Zeffy has it
  (`onCreated` in `lib/zeffy/payments.ts`); the nightly reconciliation doesn't, to stay in its time,
  since Zeffy's checkout filed that contact already. Recording a check or cash payment (A-1)
  doesn't: it makes no accounts, and `POST /api/v1/payments` finds or creates the contact by the
  member's address.
- **The spec snapshot.** The client is built against
  [`docs/vendor/zeffy-openapi-2026-11-27.json`](docs/vendor/zeffy-openapi-2026-11-27.json), Zeffy's
  spec as fetched, unedited, from <https://api.zeffy.com/api/docs/openapi.json> on 2026-11-27. The
  schemas in `lib/zeffy/schemas.ts` mirror it field for field, the client checks every answer
  against them, and `lib/zeffy/schemas.test.ts` fails when a schema and the snapshot differ. When
  Zeffy changes its API, save a new dated snapshot beside the old one, point `ZEFFY_SPEC_SNAPSHOT`
  at it, and fix what the test reports.
- **No test mode.** Zeffy has no sandbox, so nothing local or in CI calls it, and its keys are
  never set there. The tests answer the client with synthetic fixtures (`lib/zeffy/fixtures.ts`:
  the membership form, under its real ids and also with the category Zeffy gives the real one, a
  stand-in for the sponsors' campaign, a ticketing campaign, a donation form, payments with
  auto-renew, a refund, a lost dispute and one recorded by hand, contacts, and every error
  envelope), and a net guard in
  `lib/zeffy/client.test.ts` fails the suite if a test opens any network connection. The webhook
  (M-5) is tested with payloads signed with a made-up `whsec_` secret.
- **The keys.** `ZEFFY_API_KEY` (in Zeffy, **Settings → Integrations**; organization owners only)
  and `ZEFFY_WEBHOOK_SECRET` (the same dialog's webhook signing secret, `whsec_...`) are set by a
  human on Netlify staging and production only ([`docs/HUMAN_GATES.md`](docs/HUMAN_GATES.md)).
- **Ticket sales in the Studio** (Z-1). An event's **Zeffy ticket sale** field
  (`sanity/schemas/objects/zeffy-campaign.ts`) holds the Zeffy campaign's id and web address. Its
  input (`sanity/components/zeffy-campaign-input.tsx`) lists the Society's ticketing campaigns from
  `GET /api/zeffy/campaigns` (`app/api/zeffy/campaigns/route.ts`), ten a page. The route answers
  only editors and administrators, by their website sign-in, which the embedded Studio's requests
  carry. It leaves out the membership form, archived campaigns and ones without a public page. The
  membership form is any campaign whose category starts with `membership`, whatever its case: Zeffy
  gives the real one `MembershipV2` (`isMembershipCategory()` in `lib/zeffy/campaign-category.ts`,
  which every category check uses: My tickets and the membership rules too). It
  keeps Zeffy's list for a minute per server instance (`lib/zeffy/ticket-sales.ts`), asking Zeffy
  nothing after a 429 until its `Retry-After` has passed. Its answer holds each campaign's id,
  title, web address and dates, never the key. Without `ZEFFY_API_KEY` it answers 503
  `not-connected`, and the input says Zeffy isn't connected and lets editors paste the web address.
  The e2e app server runs with `ZEFFY_API_KEY` empty (`playwright.config.ts`).
- **Import from Zeffy** (Z-2). A Studio tool (`sanity/components/zeffy-import-tool.tsx`, added in
  `sanity.config.ts`) lists the ticket sales that no event links to, by campaign id or web address,
  drafts included, and creates draft events of the ones an editor ticks; nothing is published. The
  ticket sales, with their descriptions, come from `GET /api/zeffy/campaigns/import`
  (`app/api/zeffy/campaigns/import/route.ts`), gated like the picker's route and sharing its
  one-minute list. The Studio reads and creates the events with the editor's own Sanity sign-in
  (`useClient`, raw perspective), so Sanity checks the editor's own rights and the import needs no
  write token on the server. Each draft's ID comes from the campaign (`drafts.zeffy-<campaign id>`,
  plus the start's Unix time when a ticket sale makes several events), created with
  `createIfNotExists` after a fresh check of the links, so running the import again, or two editors
  at once, makes no duplicates. How dates map to events, and the description's conversion to rich
  text, are in `lib/zeffy/ticket-sale-import.ts`.
- **Buy tickets on event pages** (Z-3). An event page whose event links a ticket sale on zeffy.com
  shows **Buy tickets**, a link to it marked as opening Zeffy, and a **Tickets** row with the prices
  from the campaign's `rates[]` (`components/events/ticket-prices.tsx`), never `seats`, which is the
  capacity, not the tickets left. `loadTicketPrices()` (`lib/zeffy/ticket-prices.ts`) reads them on
  the server with `getCampaign`, the only call that returns rates, in a `"use cache"` function
  revalidated every 5 minutes; a failure is kept for a minute, and each server instance also keeps
  each answer for a minute, since draft mode runs cached functions on every request. The prices
  stream in their own `<Suspense>` boundary, and a visitor's request waits out Zeffy's 429s for 5
  seconds at most. Without `ZEFFY_API_KEY`, for a pasted address (no campaign code), or when Zeffy
  fails, the page has no prices but still shows Buy tickets. A members-only event's ticket sale is
  members-only like its venue (`EVENT_CONTENT` in `app/(site)/events/[slug]/page.tsx`): a viewer who
  can't see the event gets neither the link nor the prices, and Zeffy isn't asked. An event that's
  over offers neither. In the e2e tests the prices come from a stand-in for Zeffy's API
  ([Tests](#tests)).
- **My tickets on My Account** (Z-5). My Account lists the tickets the member bought on Zeffy,
  newest first: each ticket sale's title, the day they bought it, the tickets by rate ("2 × General
  admission"), whether the payment is pending or was refunded, and a link to Zeffy's receipt when
  there is one (https only). `loadMyTickets()` (`lib/zeffy/my-tickets.ts`) takes the member's
  address from their session, never from the request, finds their Zeffy contact with
  `GET /api/v1/contacts?email=` and lists its payments with `GET /api/v1/payments?contact=`. Zeffy's
  email filter also matches a contact's secondary addresses, which can be someone else's, so only a
  contact whose own address is the member's counts (whatever its case), and only the payments that
  contact bought. A ticket purchase is a payment on a ticketing campaign other than the membership
  form (Zeffy keeps the form as a ticketing campaign too; its `campaign_category` starts with
  `membership`, whatever its case), succeeded or pending, with at least one ticket. Payments are
  read leniently, so a value outside the spec snapshot elsewhere in one doesn't hide it, and nothing
  else from a payment reaches the page. Each server instance keeps a member's tickets for a minute,
  per member and address, and asks Zeffy about a member once at a time; a member's request waits for
  Zeffy 5 seconds at most. The card (`app/(site)/account/tickets-card.tsx`) streams in its own
  `<Suspense>` boundary. Without `ZEFFY_API_KEY` there's no card, and when Zeffy fails it says the
  tickets can't be shown right now. Tests: `lib/zeffy/my-tickets.test.ts`,
  `app/(site)/account/tickets-card.test.tsx` and `e2e/my-tickets.spec.ts`, against the e2e stand-in
  for Zeffy's API ([Tests](#tests)).
- **The level mapping.** A payment names the rate it bought, not a membership level.
  `zeffy_level_mappings` (`supabase/migrations/20261127231530_zeffy_level_mappings.sql`) maps a
  campaign and rate to a level: administrators read and change it on the payment review screen
  (below), where a payment whose rate isn't mapped also goes, the service role reads it, and nobody
  else sees a row (`supabase/tests/zeffy_level_mappings_test.sql`). A trigger records every change
  in `zeffy_level_mapping_changes`
  (`supabase/migrations/20261130052000_zeffy_level_mapping_changes.sql`): who made it (`changed_by`,
  null for a change from outside the Data API, such as the seed), when, and the level before and
  after. Administrators read it, and nobody writes it through the Data API
  (`supabase/tests/zeffy_level_mapping_changes_test.sql`). The local seed fills the mapping from
  `lib/zeffy/level-mapping.ts`, which holds the Society's Zeffy forms as built (decision 0026),
  with their real ids, which are public and need no key: the membership form's campaign and its
  Individual and Artist rates. Artist's is the rate that was built as Band, renamed. The form's
  Business rate isn't mapped, because Business is no longer offered (decision 0041): a payment at it
  goes to the review list. Sponsors pay on a campaign of their own, a rate for each
  sponsor tier, and every one of its rates buys Sponsor (`sponsorTierMapping()`). Its ids are
  pending: once they arrive they go into `SPONSOR_CAMPAIGN`, and until then a sponsor's payment
  goes to the review list. To add the mapping to a stack seeded before it existed:
  `awk '/^-- Zeffy level mapping\./,/^$/' supabase/seed.sql | docker exec -i supabase_db_obs-platform psql -U postgres -v ON_ERROR_STOP=1`.
  A stack seeded before decision 0026 also has the four synthetic rows of campaign
  `00000000-0000-4000-8300-010000000001`. Beside the as-built rates they give A-1 two rates for a
  level (`several_rates`), so run `supabase db reset`, or delete that campaign's rows before
  loading the section.
- **Payments** (M-5, `supabase/migrations/20261129223846_zeffy_payments.sql`). `payments` is the
  ledger: one row per membership payment (Zeffy's now; check, cash and imported ones later), unique
  by Zeffy's id, so a payment is never applied twice however often it arrives. A member reads their
  own payments. Administrators and membership managers read all of them and close the flags of the
  admin review list as themselves: a rate missing from the mapping, a payment that can't be matched
  to one member, a full refund, a lost dispute, a payment deleted in Zeffy. `apply_zeffy_payment`
  records a payment and changes the member's profile in one transaction (the expiry, the status by
  the daily job's rule, the level and auto-renew from the latest payment, the join date), unless the
  member's expiry changed since the caller read it; `flag_zeffy_payment` records a payment that
  can't be applied, without touching the membership. Both take the payment's lock before anything
  else (`supabase/migrations/20261130013856_zeffy_payment_lock.sql`), so two runs on one payment
  take turns and the later one sees what the earlier one did, whichever member each found
  (`supabase/tests/payments_race_test.sql`). `follow_zeffy_renewal`
  (`supabase/migrations/20261130084000_zeffy_renewal_follow.sql`) sets a member's auto-renew from
  a payment applied before and just read again from Zeffy, whatever its status, when it's their
  latest Zeffy payment (as in `apply_zeffy_payment`, a check or cash payment has no subscription),
  and changes nothing else (below). `zeffy_events` is the webhook's store, by
  Zeffy's event id, for the service role only. The rules (which payments count, the new expiry,
  auto-renew) are in `lib/zeffy/membership.ts`. Tests: `supabase/tests/payments_test.sql`,
  `supabase/tests/zeffy_renewals_test.sql` and `lib/zeffy/membership.test.ts`.
- **The webhook** (M-5): `POST /api/zeffy/webhook` (`app/api/zeffy/webhook/route.ts`,
  `lib/zeffy/webhook.ts`) checks the `Zeffy-Signature` header (an HMAC-SHA256 of `{t}.{raw body}`
  keyed with `ZEFFY_WEBHOOK_SECRET`, compared in constant time, refused when signed more than 5
  minutes from now), stores the event in `zeffy_events` by Zeffy's event id and answers 200 at once.
  A retry keeps its event id, so it's answered `duplicate: true` and nothing is stored or applied
  twice. It answers 503 while the secret isn't set and 400 for a bad signature. The events are
  processed from the store after the answer (`lib/zeffy/payments.ts`, `lib/zeffy/run-events.ts`):
  `payment.completed` and `payment.created` carry the payment; `payment.updated` and
  `payment.deleted` carry its id, so the payment is fetched again (with `ZEFFY_API_KEY`; Zeffy's 404
  means deleted, which flags a payment the site recorded). A membership payment is applied to the
  member with the buyer's email, or to a new account made for that address (one Supabase Auth
  refuses goes to the review list instead, see below), which gets the welcome email with a one-time
  sign-in link (`emails/welcome.tsx`, idempotency key `welcome/<payment id>`);
  then the member's MailerLite groups are synced. No account is made for an address that a member
  signed in with before and changed since (`members_with_former_email`, from the record of address
  changes: `supabase/migrations/20261130184500_members_with_former_email.sql`, op-0vy.58). Zeffy's
  renewals may keep the address typed at the first checkout, but by then the address may be
  someone else's, so the payment goes to the review list as unmatched, recorded for that member
  (for nobody when more than one member signed in with it), and a payment applied before and read
  again after the change stays as it is. On the review list (below) its card names that member,
  and its Process again button reads **Apply to this member**: the flag's member goes to the rules
  as `formerAddressOf`, and they apply the payment to that member or to nobody (op-0vy.66). It's
  applied to them while nobody signs in with the address and it was theirs before, or while they
  sign in with it again, and the answer names them with the address they sign in with (a first
  membership's welcome email goes there too). Once someone else signs in with the address, the
  payment may be that person's, so nothing changes, the flag included, and the staff member is
  told why; no account is made for the address either way. Zeffy sends `payment.created` and
  `payment.completed` together, so two runs can apply one payment at once; only the run that takes
  the welcome email sends it, since each email's new link ends the one before (while `welcome_due`
  is true, `payments.welcome_sent_at` is when a run took it, and after 2 minutes another run may
  take it). A payment applied before keeps deciding its member's auto-renew while it's their
  latest Zeffy payment: on only while it stands as paid (`succeeded`) and Zeffy still renews it.
  That's how a renewal the member cancels in Zeffy shows. Zeffy then marks every payment of the
  subscription Stopped, and when a payment's own status changes it sends `payment.updated`, so the
  payment fetched again turns auto-renew off, with no flag and no other change to the membership.
  A copy an event carries (`payment.created`, `payment.completed`) never turns it off: it can be
  older than what the site has read since. An event that fails is tried again after each later
  delivery, up to 12 times; one whose payment can't be read is set aside with its error
  (`zeffy_events.last_error`). In Zeffy, the webhook is set up under **Settings → Integrations**
  with the site's `/api/zeffy/webhook` address and the four `payment.*` events (a human step at
  launch). Tests: `lib/zeffy/webhook.test.ts`, `lib/zeffy/webhook-signature.test.ts`,
  `lib/zeffy/payments.test.ts`, `lib/zeffy/payment-store.test.ts`, `lib/zeffy/welcome.test.ts` and
  `e2e/zeffy-webhook.spec.ts`, which posts signed fixtures to the running app. The end-to-end server
  gets the made-up secret they're signed with from `lib/zeffy/webhook-fixtures.ts`.
- **An Artist's answer about the Artist Directory** (decision 0041). The membership form asks
  Artists whether they want a listing in the public directory: the exact words are in the launch
  runbook's step 8.2. A payment carries a question as its words, with no id, so
  `lib/zeffy/directory-question.ts` knows this one by "Artist Directory", and reads the answer by
  its words, as a yes or a no, or as a ticked box. No answer is kept with the payment
  (`withoutAnswers()`): the privacy policy says that answers on Zeffy's form are kept for 30 days,
  with the webhook's events. Once the payment is applied at the Artist level,
  `record_artist_directory_answer`
  (`supabase/migrations/20261230093000_artist_directory_answers.sql`) puts the choice in the
  member's [artist listing](#artist-listings), dated when they paid, unless they've chosen later on
  My Account. So the same payment read again, night after night, never undoes what they chose since.
  Nor does a renewal of the same subscription: Zeffy doesn't say whether it repeats the answers
  given at the first checkout. An answer that's missing changes nothing, and one that says neither
  yes nor no is logged with the payment's id: neither stops the payment. The welcome email tells the
  Artist where they stand. The question has to stay optional in Zeffy, because the check and cash
  payments the site writes there don't answer it. Tests: `lib/zeffy/directory-question.test.ts`,
  `lib/zeffy/payments.test.ts`, `supabase/tests/artist_directory_answers_test.sql` and
  `e2e/zeffy-webhook.spec.ts`.
- **The nightly reconciliation** (M-5, `lib/zeffy/reconcile.ts`): the daily job's first step, off
  until `ZEFFY_API_KEY` is set (its summary then says `"zeffy": "off"`, and `"failed"` if the step
  itself threw). It processes the webhook's events still waiting, then lists the payments created
  since the last run that went through all its payments, less two days (three days back the first
  time), but never more than 30 days back, and puts each through the same rules as the webhook, so
  a payment whose webhook never arrived is applied the next morning and one applied before changes
  nothing. A payment the rules can't read is logged and skipped; a run that stops early (its share
  of the run's time, 5 of 15 seconds, after which Zeffy's requests stop waiting too, or an error)
  isn't recorded as finished, so the next one asks from the same point, and its summary counts the
  payments it didn't reach (`deferred`). So a payment that fails every night is tried for 30 days,
  then the runs go on without it: while the 30-day limit cuts in, each run's errors say before when
  payments aren't asked for again, for a person to check in Zeffy. A payment whose buyer address
  Supabase Auth won't make an account for (it refuses accents, quotes and a trailing dot, which a
  checkout may take) goes to the review list as unmatched, with no account and no welcome email, so
  its webhook event and the run still finish. The runs are kept in `zeffy_reconciliations`
  (`supabase/migrations/20261129232000_zeffy_reconciliations.sql`, service role only). It writes
  the check and cash payments still "not in Zeffy yet" to Zeffy again (A-1's
  `writeOfflinePaymentToZeffy`), while the run has time left; the rest wait for the next night. It
  also deletes webhook events processed more than 30 days ago (they hold the buyers'
  details; Zeffy retries for only 3 days), those received more than 30 days ago whose 12 tries ran
  out, and runs older than 90 days. Tests:
  `lib/zeffy/reconcile.test.ts`, `lib/zeffy/reconciliation-store.test.ts`,
  `supabase/tests/zeffy_reconciliations_test.sql`, and `e2e/zeffy-reconciliation.spec.ts`, which
  runs it against the local database with a stand-in for Zeffy's list.
- **Auto-renew after a renewal cancelled in Zeffy** (op-0vy.54). Zeffy sends no event when only a
  subscription's status changes, and a renewal's payment is a year old, older than any
  reconciliation lists. So each nightly run, after its other Zeffy steps, reads again
  (`GET /api/v1/payments/{id}`) the latest applied Zeffy payment of each member on auto-renew whose
  membership ends in the next 35 days (`zeffy_renewals_to_check`), at most 20 a run, one at a time,
  the one read longest ago first (`payments.renewal_checked_at`). A payment Zeffy no longer renews
  turns the member's auto-renew off through `follow_zeffy_renewal`, by the payment's own row (the
  buyer's email may not be the member's address a year on). My Account then says "Auto-renew: Off"
  (and "Expiring soon" in the last 30 days), and the renewal reminders (30 and 7 days before) go
  out. One the run didn't reach, or couldn't read, stays first for the next run; the run's summary
  counts them under `renewals`. These reads come after the writes of the check and cash payments
  not in Zeffy yet, which leave that list once written, so the renewals, which come back every
  night, can't use up the run's time before those writes. Tests: `lib/zeffy/reconcile.test.ts`,
  `lib/zeffy/reconciliation-store.test.ts`, `supabase/tests/zeffy_renewals_test.sql`, and
  `e2e/zeffy-reconciliation.spec.ts`, whose stand-in for Zeffy has renewals cancelled both ways.
- **The payment review list** (M-5): `/admin/payments` (`app/admin/payments/`, reads in
  `lib/zeffy/review.ts`, Server Functions in `lib/zeffy/review-actions.ts`; steps for volunteers in
  [`docs/volunteer-guide/payment-review.md`](docs/volunteer-guide/payment-review.md)), for
  administrators and membership managers. It lists the open flags, oldest first, each with its
  reason, the buyer and amount from the stored Zeffy details, the member, and links to Zeffy's
  receipt and sign-in page (Zeffy documents no address for one payment). Resolve and Dismiss close
  a flag as the staff member, through row level security, and only the flag the list showed: one
  flagged again since is left alone. Process again (an unmapped rate, or an email two accounts
  share) puts the payment through the webhook's rules with the service role, after the role check,
  which may make the account and send the welcome email, and closes the flag as reprocessed. Where
  `ZEFFY_API_KEY` is set it reads the payment from Zeffy first and goes by Zeffy's copy, so a
  refund, lost dispute or deletion the webhook missed (every delivery failed, and the payment is
  older than the reconciliation reads) flags it for that instead of applying it (a deletion with
  `flagDeleted`, as the webhook does); if Zeffy can't be read, nothing changes. A payment Zeffy
  marked Stopped since it went through (as it marks every payment of a cancelled renewal) is
  applied from the stored copy, without auto-renew (`renewalStopped`). Without the key (locally,
  in CI and the e2e tests) the stored details go through. Administrators add an unmapped rate to
  the mapping from its payment's card (the level named in the rate's title is suggested) and the
  payment is applied at once, Zeffy read before the rate is added; below the list they change,
  remove and add mapped rates. Tests: `lib/zeffy/review.test.ts`,
  `lib/zeffy/review-actions.test.ts`, `lib/zeffy/review-state.test.ts`, the components' tests in
  `app/admin/payments/`, and `e2e/admin-payments.spec.ts`.
- **Manage payment or auto-renew on My Account** (M-6). Members update their card and cancel
  auto-renew on Zeffy, in their own Zeffy account, which they sign in to with the address they paid
  with. Zeffy has no such page for each organization. My Account's membership card links there for
  members whose latest applied payment (`period_end` set, latest `paid_at`) has `kind` `zeffy` and
  Zeffy's own type `online`, so not one entered in Zeffy by hand. It also links there for members on
  auto-renew (`managedOnZeffy()` in `lib/members/membership.ts`). `getMyAccount()` reads that one
  payment as the member, through row level security, filtered to the member's own because staff
  read everyone's. The link's address, `ZEFFY_MANAGE_PAYMENT_URL` in `lib/zeffy/manage-payment.ts`,
  is Zeffy's sign-in page, https://www.zeffy.com/login, with a note under the link to sign in with
  the email address they paid with (decision 0022). The renewal notices to members on auto-renew
  have the same link. The card's Auto-renew row is `profiles.auto_renew`, which the webhook and the
  nightly reconciliation set from the latest payment's `recurring.status`. Tests:
  `app/(site)/account/account-cards.test.tsx`, `lib/account/my-account.test.ts` and
  `e2e/account.spec.ts`, which keeps Zeffy offline.
- **At launch** (backlog Q-5): the same campaign and rate ids go into the staging and production
  tables (the seed's level mapping section above, loaded on its own), and Parker checks the whole
  flow with one real membership payment on staging, refunded afterwards (decision 0007).

### Joining and renewing

`/join` (`app/(site)/join/page.tsx`, backlog M-4) is the Membership Benefits & Join page. Members
join and renew the same way (decision 0002): My Account's Join and Renew buttons and the renewal
emails come here.

- **Levels and prices.** `lib/members/levels.ts` has each level's yearly price and who it's for
  (board decisions §1). Prices aren't in Sanity. The Society charges them on its Zeffy form, so a
  price changes there first, then in that file. The Zeffy fixtures take their prices from it.
- **Benefits.** They come from Site settings' benefits table (`siteSettings.membershipBenefits`),
  read by `sanity/content/join-page.ts`. A card builds on the nearest level before it whose benefits
  it has all of: it says "Everything in Individual, plus" and lists only the others
  (`lib/join/benefits.ts`). So Sponsor builds on Individual, because only Artist has the Artist
  Directory listing. Until Site settings exists, or without a Sanity project, the board's table
  shows.
- **Two levels, and Sponsor apart.** **Choose a membership** offers Individual and Artist
  (decision 0041). Sponsor has a section of its own below it, `/join#sponsor`, which the Sponsors
  page links to. What streams in above it pushes it down, so `ArriveAt`
  (`components/layout/arrive-at.tsx`) goes to it again after each part.
- **Artist's listing is public.** Artist's card says so before the Join button, and that Zeffy's form
  asks whether they want one (decision 0041; [Zeffy](#zeffy-payments)).
- **Age.** `AGE_RULE` in `lib/members/levels.ts` says how old members have to be (decision 0041). It
  stands above the cards, and the privacy policy and the terms of use say it in the same words, so
  it's legal text: see [the legal pages](#contact-privacy-terms-and-the-404-page) before you change
  it. The website doesn't ask anyone's age.
- **Linked, not embedded.** Zeffy can't preselect a level from a link or an embed: its only
  documented link parameter is UTM tracking, which ticketing forms ignore. So every Join button is
  a link to the same form, and each card names the option to choose there ("On Zeffy's form, choose
  Artist"): Zeffy names the form's rates like the levels, without prices (decision 0026). Sponsor's
  is the exception: sponsors have a Zeffy campaign of their own, a rate for each sponsor tier, so
  the Sponsor card links to that form and says to choose a tier there. The link reads "Join as
  Artist (opens Zeffy)" to screen readers. Zeffy documents no event for a finished payment inside its
  embed, and its thank-you redirect loads inside the frame. A same-tab link plus the form's own
  redirect gives the payer Zeffy's whole page and brings them back to the site.
- **Where the form's address is set.** In the Studio, in **Site settings → Membership → Zeffy
  membership form** (`membershipFormUrl`). That way it changes without a code change.
  `lib/join/zeffy-form.ts` accepts only a Zeffy form's address (the Studio checks it with the same
  rule) and rebuilds the link from its parts. Until it's set, the page shows a marked placeholder
  instead of the Join buttons. Parker or the Society creates the form in the Society's Zeffy account
  before launch (decision 0020, Q-20261129-222701-863), never an agent. It has one yearly rate each
  for Individual and Artist, named like the levels (it was built with Band and Business rates:
  runbook, step 8.2), and its "custom thank-you page" set to `<site>/join/thanks` (decision 0026).
  Its address is in the development dataset's Site settings. The sponsors' form has its own setting,
  **Zeffy sponsor form** (`sponsorFormUrl`), with the same rule: until it's set, the Sponsor card
  shows a marked placeholder instead of its Join button.
- **Sign in first.** The payment webhook (M-5) matches a payment to a member by the email given on
  Zeffy's form. So the page asks visitors to sign in first and pay with the same email. A signed-in
  member sees the address to pay with and where their membership stands (`findMyMembership()` in
  `lib/account/my-account.ts`). A lapsed member on auto-renew is told to update their card on Zeffy
  first, with the link on My Account, and to choose a level only if Zeffy has already cancelled the
  renewal (decision 0021). A member whose payment waits on the payment review list is told, as on
  [My Account](#my-account), that we have it and they don't need to pay again.
- **The thank-you page.** `/join/thanks`, which Zeffy's redirect opens. For a signed-in member it
  asks `GET /api/membership/status` every 3 seconds for about a minute
  (`components/join/membership-check.tsx`, rules in `lib/join/thanks.ts`). That route answers the
  caller's own level and end date, read from the session under row level security; visitors get a
  401, and nothing is cached. The page shows the membership once the webhook has recorded the
  payment, meaning it's active and its level or end date has changed. It compares with the
  membership as the Join page found it, kept in the tab's `sessionStorage` for 3 hours, so a payment
  recorded before Zeffy brought the member back shows at once. After the minute, and for visitors at
  once, it says "We'll email you as soon as it's confirmed." Every change is announced in one
  `role="status"` region.
- **Tests.** `e2e/join.spec.ts` keeps Zeffy offline: every request leaving the machine is refused,
  and the form's made-up address gets a stand-in page. It records payments the way M-5 will, by
  writing the profile with the service role. The timeout runs on Playwright's fake clock.
  `e2e/account.spec.ts` covers this page too for a member whose payment waits on the review list.

### Donating

`/donate` (`app/(site)/donate/page.tsx`, backlog P-6) shows what gifts pay for, beside the
Society's Zeffy donation form embedded in the page. Zeffy takes the gift and keeps its record. The
site keeps no donation record of its own, only the webhook's copy of Zeffy's message (with the
donor's details), which the nightly reconciliation deletes 30 days after it's processed (the
reconciliation runs once `CRON_SECRET` and `ZEFFY_API_KEY` are both set).

- **A frame, no script.** The page frames the form's embed address
  (`https://www.zeffy.com/embed/donation-form/<form name>`), which `lib/join/zeffy-form.ts` rebuilds
  from the form's parts. It doesn't load Zeffy's embed script: a script on the page would run as
  this site, able to do whatever the signed-in visitor can, while a frame from zeffy.com can't
  read or change the page. Without the script the frame keeps one height, and a long step of the
  form scrolls inside it. The frame is titled "Donation form on Zeffy", allows `payment`, which
  wallets such as Apple Pay and Google Pay need in a frame (Zeffy's own embed code asks for it with
  the older `allowpaymentrequest`), and loads as it nears the screen. A link under it opens the
  form's own page on Zeffy, for when the frame stays blank: Zeffy's bot check answers a headless
  browser with a 403, and the frame then shows nothing (seen from the factory). The form keeps Zeffy's own thank-you page, which shows in the frame
  (Q-20261211-021023-26386's answer): unlike the membership form, it needs no redirect.
- **Where the words and the form's address are set.** In the Studio, **Site settings → Donate
  page** (`donateIntro`, `donateImpact`, `donationFormUrl`), read by
  `sanity/content/donate-page.ts`. The impact copy takes paragraphs, bulleted lists, bold, italic
  and links. Until it's written, a box marked Placeholder shows the concept's example words: the
  board still owes the real ones. Until the form's address is set, a placeholder takes the form's
  place. The Studio refuses an address that isn't a Zeffy form's, and warns about one that isn't a
  donation form's: the membership form there would make each donor a member. Decision 0027 let the
  page go ahead with placeholders. The development dataset has the Society's real donation form
  (Q-20261211-021023-26386, answered on 2026-12-11), and production's Site settings has had it since
  2026-12-26.
- **PayPal, for people who prefer it** (decision 0041). Under the form, "Prefer PayPal? Give with
  PayPal" links to the Society's donation page on PayPal, from **Site settings → Donate page →
  PayPal donation link** (`paypalDonationUrl`). While that's empty, the page doesn't mention PayPal.
  The Studio and the page take only an https address on paypal.com or paypal.me
  (`lib/donate/paypal-link.ts`). It's a plain link: nothing loads from PayPal, and gifts made there
  reach neither the site nor Zeffy.
- **Tests.** `e2e/donate.spec.ts` keeps Zeffy and PayPal offline, and answers the embed's address
  with a stand-in page. The placeholders, and the page without a PayPal link, are unit tests
  (`components/donate/donate-content.test.tsx`).

## ClubExpress import

`scripts/import/` moves the Society's members from ClubExpress to the website (backlog G-1): it reads
the member export (a CSV file) through a mapping config, `scripts/import/clubexpress-mapping.json`,
and for each member makes a confirmed account (or finds the one they have), with the level and the
expiry date ClubExpress had, recorded as one payment of kind `import`. Rows with the same email
address become one member, from the row that ends last. Anyone whose membership ended more than 5
years ago is left out (decision 0033). It emails no one and writes nothing unless asked:

```bash
# Dry run: prints the report, writes nothing.
pnpm import:clubexpress export.csv --mapping mapping.json
# The import. Running it again changes nothing.
pnpm import:clubexpress export.csv --mapping mapping.json --write
```

The config has the real export's columns and member types, but no levels: Parker confirms those, in
a copy passed with `--mapping`. Until a member type has a level, nobody of that type is imported.

It uses `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SECRET_KEY`, and refuses any project but a local
stack unless `--allow-host <host>` names it. Importing the real export is a human step (backlog G-2,
decision 0027): only on synthetic data here. [`docs/clubexpress-import.md`](docs/clubexpress-import.md)
explains the report, the mapping and what each member gets; `record_import_payment`
(`supabase/migrations/20261211030000_clubexpress_import.sql`) records each membership. Tests:
`scripts/import/*.test.ts` on a synthetic export (`scripts/import/fixtures/`),
`supabase/tests/clubexpress_import_test.sql`, and `e2e/clubexpress-import.spec.ts`, which runs the
command against the local stack and signs an imported member in.

## Scripts

| Command                   | What it does                                                       |
| ------------------------- | ------------------------------------------------------------------ |
| `pnpm dev`                | Start the development server on port 3000                          |
| `pnpm build`              | Production build                                                   |
| `pnpm start`              | Serve the production build                                         |
| `pnpm lint`               | ESLint (Next.js core-web-vitals and TypeScript rules)              |
| `pnpm typecheck`          | Generate Next.js route types, then `tsc --noEmit` (strict mode)    |
| `pnpm test`               | Unit tests with Vitest, once                                       |
| `pnpm test:watch`         | Unit tests in watch mode                                           |
| `pnpm test:e2e`           | Playwright end-to-end tests (desktop and 390px phone, in Chromium) |
| `pnpm guide:screenshots`  | Retake the volunteer guide's screenshots (see Tests)               |
| `pnpm test:db`            | Database tests (pgTAP) against the local Supabase stack            |
| `pnpm fixtures:generate`  | Regenerate `supabase/seed.sql` from `scripts/fixtures/`            |
| `pnpm fixtures:sanity`    | Load the Sanity fixtures into the development dataset              |
| `pnpm content:starter`    | Write the Society's starter content to a file (see Content Studio) |
| `pnpm import:clubexpress` | Import members from a ClubExpress export (see ClubExpress import)  |
| `pnpm check:dataset`      | Check that anonymous queries can't read the Sanity dataset         |
| `pnpm email:preview`      | Preview the email templates at http://localhost:3030               |
| `pnpm format`             | Format the code with Prettier                                      |
| `pnpm format:check`       | Check formatting without writing changes                           |

## Tests

- **Unit tests** (Vitest + Testing Library, jsdom) live next to the code as `*.test.ts` or
  `*.test.tsx`. Vitest can't render `async` Server Components; cover those with end-to-end tests.
- **End-to-end tests** (Playwright) live in `e2e/`. Every test runs at desktop size and at phone
  width (390px). Locally, Playwright starts `pnpm dev`, or reuses a dev server already running on
  port 3000. With `CI=1` it serves the production build instead, so run `pnpm build` first. Set
  `E2E_PORT` to use another port.
- **The end-to-end tests run twice in CI**, because the blog is hidden unless the site is built with
  `SHOW_BLOG=true` (decision 0041). `pnpm test:e2e` checks the site as it launches, without the
  blog. A test that needs the blog has `@blog-shown` in its title (`e2e/support/blog.ts`), and
  `SHOW_BLOG=true pnpm test:e2e` runs only those. With `CI=1`, build with the same value first. A
  dev server that's already running keeps the value it started with.
- **Content in end-to-end tests** comes from a stand-in for Sanity, never from Sanity itself:
  `e2e/support/sanity-stand-in.mts`, a small server that answers the app's GROQ queries with groq-js
  over the documents in `e2e/fixtures/sanity-content.mts`. It acts like a private dataset (no
  token, no content). Playwright starts it on `E2E_PORT` + 400 and gives the app
  `SANITY_API_HOST_STAND_IN` (loopback addresses only, see `lib/env/schema.ts`), a made-up project ID
  and made-up tokens. It takes writes with the write token only (mutations and image uploads, as
  member gig submissions make them), keeps them in memory, and queries see them;
  `queryStandIn()` and `deleteFromStandIn()` in `e2e/support/sanity.ts` read and remove them. Next.js reads the project ID when it builds, so for `CI=1` build with the
  same values: `NEXT_PUBLIC_SANITY_PROJECT_ID=e2estandin SANITY_API_HOST_STAND_IN=http://127.0.0.1:3400 SANITY_API_READ_TOKEN=e2e-stand-in-token pnpm build`
  (CI does). A dev server you started yourself doesn't have them: stop it and let Playwright start
  one. Add documents there for your own tests, kept out of menus so the layout tests still see the
  built-in ones, and date them with `daysFromNow()` or `startIn()` from `e2e/fixtures/clock.mts`,
  never the clock: the stand-in and each test worker load the fixtures at different times, and
  both take the dates from the run's `E2E_CLOCK_ANCHOR` (set in `playwright.config.ts`), so they
  agree even when a run crosses midnight. A stand-in you start yourself needs the tests' value.
  For draft mode, a test opens a shared preview link (`openSharedPreviewLink()` in
  `e2e/support/sanity.ts`): the stand-in holds the link's secret, and the server sets its own
  draft-mode cookie, so this works against both `pnpm dev` and the production build. Photos and
  logos point at Sanity's image CDN, so a spec that opens a page showing them, the home page
  included (its sponsor band), stops those requests leaving the machine: `blockSanity()`, or a
  `context.route` that aborts everything but loopback. Behind those, both projects in
  `playwright.config.ts` send every request that isn't for loopback to a proxy on a closed port,
  so one a spec forgot fails at once (`net::ERR_PROXY_CONNECTION_FAILED`) instead of leaving. To
  see what a spec forgot, run it with that proxy pointed at one that logs what reaches it.
- **Emails in end-to-end tests** go to the local stack's Mailpit, never through Resend: Playwright
  gives the app server `EMAIL_FROM`, `MAILPIT_URL` and an empty `RESEND_API_KEY`, which wins over
  `.env.local`. It also gives it the local service role key (`SUPABASE_SECRET_KEY`, or what
  `supabase status` prints), which the classifieds queue needs to email posters.
- **Roles, listings and files in end-to-end tests:** the tests' admin client is the service role, so
  it may do only what the site's server code does (see
  [Migrations and database tests](#migrations-and-database-tests)). What the site does as whoever is
  signed in, a test does as them too: `addListings()` (`e2e/support/listings.ts`), `giveRole()`
  (`e2e/support/supabase-roles.ts`), or `clientAs()` (`e2e/support/supabase-auth.ts`) for the rest.
  Don't grant the service role more for a test: that would hide a grant production is missing.
- **Zeffy in end-to-end tests:** the app server runs with an empty `ZEFFY_API_KEY`, so the site's
  Zeffy features stay off, except what it reads from Zeffy to show people
  (`lib/zeffy/read-client.ts`): the event pages' ticket prices and My tickets. They ask a stand-in
  for Zeffy's API, `e2e/support/zeffy-stand-in.mts`, which serves the campaigns in
  `e2e/fixtures/zeffy-campaigns.mts` and the contacts and payments each test gives it
  (`holdZeffyContact()` in `e2e/support/zeffy.ts`; it finds a contact by its own address or a
  secondary one, as Zeffy does, and `failZeffyContactLookups()` makes an address's look-ups fail),
  and lists the requests it got. Playwright starts it on `E2E_PORT` + 600 and gives the app
  `ZEFFY_API_URL_STAND_IN` (loopback addresses only); the app sends it a made-up key
  (`lib/zeffy/stand-in.ts`). Nothing reaches Zeffy.
- **The volunteer guide's screenshots** (`docs/volunteer-guide/images/`) come from
  `pnpm guide:screenshots`, which runs `e2e/guide-screenshots/` with `playwright.guide.config.ts`;
  `pnpm test:e2e` never runs them. Retake them when you change a screen the guide shows, and look at
  every image before committing it: made-up people and content only, and no deployed site's address.
  - `admin.shots.ts` (the default) shoots the admin screens as the fixture staff, with the e2e
    stand-ins and the local stack, the way the e2e tests run. What it needs beyond the fixtures (a
    member with payments, a payment to review, a file, three digest posts) it makes and deletes
    itself, so the fixture members stay as they are. A private stack keeps other workers' test data
    out of the pictures: run the command with your `E2E_PORT` and the stack's
    `NEXT_PUBLIC_SUPABASE_URL`, `MAILPIT_URL` and `SUPABASE_SECRET_KEY`.
  - `studio.shots.ts` shoots the Content Studio, which can't run on the stand-in. With
    `GUIDE_STUDIO_TOKEN` set to an Editor token for the Sanity project in `.env.local` (the
    development project, with `pnpm fixtures:sanity` loaded), it runs the app on port 3000, the
    project's CORS origin, and signs the Studio in with the token, so no person's account shows. It
    writes one draft page and deletes it.
  - Both block every request that would leave the machine (the Studio's: all but Sanity's), hide
    the Next.js dev tools button, and save 256-colour PNGs with sharp, the copy Next.js installs.

## Continuous integration

GitHub Actions runs [`.github/workflows/ci.yml`](.github/workflows/ci.yml) on every pull request
into `develop` or `main`, and on every push to `develop`. One job installs dependencies, starts
local Supabase, and runs `pnpm lint`, `pnpm format:check` (Prettier), `pnpm typecheck`, `pnpm test`,
`pnpm test:db` (pgTAP), `pnpm build` and `pnpm test:e2e` (against the production build). Each check
runs even when an earlier one fails, and any failure fails the run. A new push to a pull request
cancels its older run. A run of content that an earlier run already passed skips the checks (see
below). CI uses no secrets.

Local Supabase (CLI 3.4.0) starts in the background right after pnpm's setup, and the Playwright
browser install starts in the background after the install. While they run, the job runs lint, the
format check, typecheck, the unit tests and the build. A fresh stack applies the migrations and
`supabase/seed.sql`, so the database and end-to-end tests see the fixture data. CI starts only
Postgres, the API gateway, Auth, the REST API, Storage (for members-only files) and Mailpit.
Studio, Realtime, Edge Functions and the logging services stay off because no test uses them yet.
A change that needs one of them in CI drops it from the `--exclude` lists in `ci.yml`. The build
runs before the stack is up (it doesn't call Supabase), so it takes `NEXT_PUBLIC_SUPABASE_URL` and
`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` from `.env.example`, and the end-to-end tests first check
that `supabase status` reports the same values. They're the well-known local demo values, not
secrets. The job's first step reserves the stack's ports (54320-54329) from Linux's ephemeral
range, so no outgoing connection can hold one when Docker binds it.

To reproduce a CI run locally:

```bash
pnpm install --frozen-lockfile
pnpm lint && pnpm format:check && pnpm typecheck && pnpm test
supabase start && pnpm test:db
NEXT_PUBLIC_SANITY_PROJECT_ID=e2estandin SANITY_API_HOST_STAND_IN=http://127.0.0.1:3400 \
  SANITY_API_READ_TOKEN=e2e-stand-in-token pnpm build
CI=1 pnpm test:e2e
```

The build takes the Supabase URL and key from `.env.local` (see
[Environment variables](#environment-variables)), and the Sanity values on its command line point
it at the end-to-end tests' stand-in for Sanity, as CI's build does. CI has no `.env.local`: the
app server gets only what the workflow and `playwright.config.ts` give it. To match that exactly,
move `.env.local` aside for the build and the tests, and export the two `NEXT_PUBLIC_SUPABASE_`
values from `.env.example` instead.

CI's database is always fresh. To match it on a stack that's already running, run
`supabase db reset` first (see [Local Supabase](#local-supabase)).

When the end-to-end tests fail, the run keeps the Playwright HTML report for 7 days as the
`playwright-report` artifact. Fetch it with
`gh run download <run-id> -n playwright-report -D playwright-report`, then open it with
`pnpm exec playwright show-report`.

CI is a single job, so dependencies install once. That was chosen while the repository was private
on GitHub's free plan (2,000 Actions minutes a month, each job billed rounded up to the minute). The
repository is public now ([decision 0011](docs/decisions/0011-public-repository.md)), so Actions
minutes on GitHub's standard runners are free. A short run still answers sooner, so CI keeps runs
short:

- Starting local Supabase takes about two minutes, mostly pulling its Docker images, so everything
  up to the database tests runs while it starts.
- The unit tests run two workers, one per CPU of the runner. The end-to-end tests stay on one: with
  two, the Sanity Studio test sometimes never drew its screen, even given 15 s.
- A run that passes every check records the tree it tested as a `passed-tree-<tree>` artifact,
  kept 7 days. A later run of the same tree skips the checks and succeeds, with a notice that links
  the run that passed. That's usually the push to `develop` when a pull request merges into a
  `develop` that hasn't moved since the pull request's last run. A run of a new tree runs every
  check.

## Hosting (Netlify)

Netlify builds the site as [`netlify.toml`](netlify.toml) says: `pnpm run build`, then Netlify's
Next.js adapter (OpenNext, `@netlify/plugin-nextjs`) turns the build into a server function and
`proxy.ts` into an edge function, and connects the Next.js cache to Netlify's CDN. Netlify adds the
adapter by itself only to a site created by linking a repository in its dashboard, so
`netlify.toml` names it. It isn't in `package.json`: Netlify then installs the latest version on
every build, as its docs recommend. Without the adapter, Netlify publishes the raw `.next` folder,
every page is a 404, and the build's manifest files are public.

- Every push to `develop` updates the develop branch deploy. Its address is never written in this
  public repository, in pull requests or in their comments
  ([decision 0017](docs/decisions/0017-deploy-address-not-in-repo.md)): agents that need it for a
  deploy check read it from Netlify or local, untracked config. Pull requests get no deploy preview.
- `main` is production. Until launch its deploy is the test site, at a temporary domain that is never
  written here either
  ([decision 0036](docs/decisions/0036-test-site-on-production-deploy.md)). Setting it up, updating
  it and moving it to the primary domain are in the
  [launch runbook](docs/launch/launch-runbook.md), sections 9 and 11.
- **One primary domain** ([decision 0032](docs/decisions/0032-domains-and-society-email.md)). The
  Society's other domains, and every `www` name, are Netlify domain aliases that answer with a 301
  to the same page on the primary. Netlify does that itself only for the primary's own `www` name,
  and its rule for the others would have to name them in this public repository. So
  `lib/site/primary-domain.ts` does it, called first in `proxy.ts`: on the production deploy, any
  domain but `SITE_URL`'s goes there, except the site's `netlify.app` addresses. The Host header
  decides under `next start`, so a build made with `CONTEXT=production` and a made-up `SITE_URL`
  shows it locally: `curl -sI -H 'Host: alias-one.example.org' http://localhost:3000/sign-in`.
- **Image services don't get people's photos.** Netlify's gives anyone a copy of any picture on the
  site, at any size, and keeps it: one of an artist's photo would outlive a hidden listing. So
  `lib/site/resized-copies.ts`, called in `proxy.ts`, lets it copy only the pictures built into the
  site, such as the header's logo. `next/image` works for those. Any other picture at an address of the
  site's own shows as a broken image through it, under `pnpm dev` too. A rule in `netlify.toml`
  switches off an address left from an older version of Netlify's adapter, which `proxy.ts` can't
  guard. On a deploy, both of these answer 404:
  `curl -sI '<site>/.netlify/images?url=/apple-icon.png&w=64'` and
  `curl -sI '<site>/_ipx/x.png?url=/apple-icon.png&w=64&q=75'`.
- Cache Components and Partial Prefetching work on Netlify
  ([decision 0008](docs/decisions/0008-cache-components.md)).
- A working deploy answers 200 for `/sign-in` and 404 for `/server/app/index.html`, a build file
  that only a deploy without the adapter publishes. (`/routes-manifest.json` is no test: the
  `[slug]` route answers it with the site's not-found page and status 200.)
- `GET /api/health` shows which outside services the deploy is set up for, and whether it lets
  search engines in, so whoever sets the variables in Netlify can check that it sees them. It
  answers `true` or `false` for each of these, and never a value or a length:

  | Key                  | True when                                                         |
  | -------------------- | ----------------------------------------------------------------- |
  | `resend`             | `RESEND_API_KEY` is set                                           |
  | `emailFrom`          | `EMAIL_FROM` is set to an address that isn't at `resend.dev`      |
  | `supabase`           | `NEXT_PUBLIC_SUPABASE_URL` and `..._PUBLISHABLE_KEY` are both set |
  | `supabaseSecretKey`  | `SUPABASE_SECRET_KEY` is set                                      |
  | `sanity`             | `NEXT_PUBLIC_SANITY_PROJECT_ID` is set, not to the placeholder    |
  | `sanityReadToken`    | `SANITY_API_READ_TOKEN` is set                                    |
  | `sanityWriteToken`   | `SANITY_API_WRITE_TOKEN` is set                                   |
  | `zeffy`              | `ZEFFY_API_KEY` is set                                            |
  | `zeffyWebhookSecret` | `ZEFFY_WEBHOOK_SECRET` is set                                     |
  | `mailerlite`         | `MAILERLITE_API_KEY` is set                                       |
  | `searchEngines`      | robots.txt lets search engines in: `ALLOW_SEARCH_ENGINES` is on   |

  "Set" means set to a value the site accepts (a malformed one stops the build anyway). Anyone can
  open it, and no browser or CDN keeps a copy. A changed variable shows after the next deploy.

- On the free plan, Netlify adds a "Powered by Netlify" badge to the bottom right corner of every page
  of the production deploy, and of no other. It stays, and the pages leave room for it
  ([decision 0038](docs/decisions/0038-netlify-badge-stays.md)).
- `curl -H 'x-nf-debug-logging: 1'` shows the cache headers Netlify's CDN otherwise keeps to
  itself: `debug-netlify-cdn-cache-control`, `debug-netlify-cache-tag`, and
  `debug-x-nf-edge-functions` when the proxy ran. Netlify prints the tags in lower case. Its own
  cache tags ignore case, but the names a publish sends don't, so a publish simulated with names
  copied from there clears nothing (op-3ad.47).
- The security headers (HSTS, `nosniff`, the referrer policy, `frame-ancestors`) come from
  `headers()` in `next.config.ts`, not from `netlify.toml`: Netlify adds none of them itself, and
  its own header rules skip server-rendered pages. `curl -sI <site>/sign-in` shows them on a deploy
  (on a netlify.app address the HSTS line is Netlify's own, with `includeSubDomains; preload`).
  Files Netlify's CDN serves itself (`/_next/static/*`) get none of them.
- To try a Netlify build without an account, use the Netlify CLI (not a project dependency):
  `NETLIFY_TELEMETRY_DISABLED=1 npx netlify-cli build --offline`. `npx netlify-cli serve` builds
  again and serves the result locally, without Netlify's CDN, so a page revalidated with
  `revalidateTag(tag, "max")` stays stale there (decision 0008).

## Project layout

```
.github/        CI workflow (GitHub Actions)
app/            Next.js App Router: pages, layouts, route handlers
components/     Shared UI: components/ui/ (buttons, cards, form fields, modal…), the layout shell (components/layout/), home page sections (components/home/), the newsletter signup box (components/newsletter/), page blocks (components/blocks/), page templates (components/templates/) and form classes
lib/            Server and shared code: Supabase clients, sign-in helpers, sending email, the daily jobs, the MailerLite sync, the Zeffy client
netlify/        Netlify Functions: the daily jobs' schedule (netlify/functions/)
netlify.toml    How Netlify builds the site (see Hosting (Netlify))
proxy.ts        Runs before every request: sends other domains to the primary one, keeps image services from copying people's photos, refreshes Supabase sessions
e2e/            Playwright end-to-end tests
emails/         Email templates (React Email)
scripts/        Synthetic fixtures (scripts/fixtures/), the seed generator, the ClubExpress importer (scripts/import/)
sanity/         Sanity client, live preview helpers, Studio structure and content schemas
supabase/       Local Supabase config, migrations, seed and pgTAP tests
docs/           Specs, decisions, design concept, backlog, vendors' API specs (docs/vendor/)
tools/          Helper scripts for the agent team
```

## Components

The shared components (backlog D-3) are in `components/ui/`: buttons, cards, tags, pill filters, a
data table, form fields, a modal, toasts, the members-only lock overlay, and event, post and sponsor
cards. With `pnpm dev` running, <http://localhost:3000/dev/components> shows them all with
placeholder content (development only: a production build answers 404 there).
[`docs/design/components.md`](docs/design/components.md) says what each one is for and the rules
they follow, such as never passing members-only content to a component that blurs it.

## Design tokens

Colors, fonts, type sizes, spacing and radii come from the approved concept
(`docs/design/prototype.html`) and live in `app/globals.css` as Tailwind theme tokens. Use their
classes (`bg-canvas`, `text-muted`, `rounded-card`), never hex values or Tailwind's own palette; a
unit test fails on hard-coded colors. [`docs/design/tokens.md`](docs/design/tokens.md) lists the
tokens, the WCAG contrast of each color pair, and how to swap in the Society's real brand.

## Site layout

Every page in the `app/(site)/` route group (the public pages, sign-in and My Account) gets its
header, `<main>` and footer from `app/(site)/layout.tsx` (backlog D-2). The Studio has none.

- **Pages** render their content without a `<main>` of their own: the layout's carries the id the
  "Skip to main content" link targets. Most start with `<PageHeader title="…" intro="…" />`
  (`components/layout/page-header.tsx`), the blue band that holds the page's one `<h1>`.
- **Menus** (`lib/site/navigation.ts`): Events, Artist Directory, Classifieds, Sponsors and Donate
  are always in the header, with Blog after Events while the blog is shown, plus the pages and links
  editors put in a menu (a page's Show in menu; Other menu links in Site settings), which
  `sanity/site-chrome.ts` loads in a `"use cache"` function. With no Sanity project, or if Sanity
  fails, the built-in links still show. Below the `lg` breakpoint (1024px) a Menu button opens the
  menu; Escape closes it and puts focus back on the button.
- **Account links**: Sign in and Join, or My Account, from `getCurrentUser()` inside `<Suspense>`,
  so the rest of the header is prerendered. Without Supabase settings, everyone is a visitor.
- **The footer** shows Site settings' footer fields and the editors' footer links.

## Next.js 16 notes

- This project uses Next.js 16 with **Cache Components** and **Partial Prefetching** enabled
  (`next.config.ts`), and Turbopack for dev and build. Both stay on, on Netlify too
  ([decision 0008](docs/decisions/0008-cache-components.md)). Some APIs differ from older
  versions: read the docs bundled in `node_modules/next/dist/docs/` before relying on memory (see
  `AGENTS.md`).
- Every build compiles from scratch: `next.config.ts` turns Turbopack's build cache off
  (`turbopackFileSystemCacheForBuild`). With it on, a build that started from an older `.next/cache`
  sometimes shipped the old CSS, and Netlify keeps that folder from one deploy to the next. CI
  doesn't keep it, so the "No build cache found" warning in CI's log is expected.
- With Cache Components on, the route segment configs `dynamic`, `dynamicParams`, `revalidate` and
  `fetchCache` don't exist, and `runtime` must go, even `runtime = 'nodejs'`. Cache with
  `"use cache"` and `cacheLife` instead, and adapt recipes from other docs that export them.
- `next-env.d.ts` and the route types in `.next/` are generated by `next dev`, `next build` and
  `next typegen`. They're git-ignored; `pnpm typecheck` regenerates them first.
