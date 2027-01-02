# Launch runbook (Launch 1 and Launch 2)

**For:** Parker, who carries out every step. Production settings, accounts, DNS and real payments
are human gates ([`HUMAN_GATES.md`](../HUMAN_GATES.md)). Agents keep this runbook up to date and
never run its steps. **Why:** backlog Q-5; the two launches of decision
[0002](../decisions/0002-soft-launch-plan.md); Zeffy in place of Stripe, decision
[0007](../decisions/0007-zeffy-payments.md); written now with placeholders, decision
[0027](../decisions/0027-launch-prep-go-aheads.md). **Status:** draft. Values marked **FILL IN**
aren't known yet.

How to read it:

- The Society owns three domains ([decision 0032](../decisions/0032-domains-and-society-email.md)).
  `primary.example.org` stands for the primary one, which is the site's address, without `www`.
  `alias-one.example.org` and `alias-two.example.com` stand for the other two. They and every `www`
  name only send visitors on to the primary (step 11.4). The real domains are never written in this
  repository: Parker has them.
- **The test site** is the production deploy until launch, at a temporary domain of Parker's:
  `test.example.com` here ([decision 0036](../decisions/0036-test-site-on-production-deploy.md)).
  Start with section 9, which puts sections 4 to 8 in order for it. The real address is never
  written in this repository, in pull requests or in comments, and neither is the develop deploy's
  ([decision 0017](../decisions/0017-deploy-address-not-in-repo.md)).
- Keys, tokens and passwords go straight from each service's dashboard into Netlify or the
  service that needs them. Never onto the factory server, into CI, into chat, or into the
  repository (decisions 0007 and 0027).
- **Decide** marks a choice for Parker. Section 1 lists them all.

Contents: [1 What each launch switches on](#1-what-each-launch-switches-on) ·
[2 Timeline](#2-timeline) · [3 Accounts](#3-accounts) ·
[4 Production environment checklist](#4-production-environment-checklist) ·
[5 Supabase](#5-supabase-production-project) ·
[6 Sanity](#6-sanity-production-project-and-content) ·
[7 Email](#7-email-resend-and-email-authentication) ·
[8 Payments go live](#8-payments-go-live-zeffy) · [9 The test site](#9-the-test-site) ·
[10 Go/no-go](#10-gono-go) · [11 Launch day](#11-launch-day) · [12 Smoke tests](#12-smoke-tests) ·
[13 The first days](#13-the-first-days) · [14 Rollback](#14-rollback) · [15 Launch 2](#15-launch-2)

## 1. What each launch switches on

`develop` already holds most of Launch 2 as well as Launch 1. A Launch 2 feature stays off until its
setting is made, except the classifieds:

| Feature | Launch | Switched on by |
| --- | --- | --- |
| Public pages: home, events, sponsors, About & Volunteer, Donate, Contact, privacy and terms, 404, redirects from old addresses | 1 | the deploy and the content |
| **The blog**: its pages, the home page's latest posts and the Monthly digest screen | **hidden** ([decision 0041](../decisions/0041-board-prelaunch-feedback.md)) | `SHOW_BLOG`, which stays unset. `true` and a new deploy bring them back, with every post published by then |
| Search engines: robots.txt lets them in and names the sitemap | 1 | `ALLOW_SEARCH_ENGINES`, on launch day only (step 11.3). Until then the production deploy, which is the test site, keeps them out ([decision 0036](../decisions/0036-test-site-on-production-deploy.md)) |
| Sign-in, My Account, members-only content, venue directory, admin screens | 1 | the Supabase and Sanity variables (section 4) |
| Artist Directory ([decision 0041](../decisions/0041-board-prelaunch-feedback.md)) | 1 | the Supabase variables (section 4). The header links it from the start, and it says that no artists are listed yet until an Artist member fills in their listing on My Account |
| Join and renew on Zeffy, the payment webhook, the payment review list, check and cash payments written to Zeffy, Buy tickets, the Studio's ticket sale picker, Zeffy contact updates | 1 | the Zeffy variables, the webhook in Zeffy and the membership form's address (section 8) |
| Sign-in emails, the welcome email | 1 | Resend and Supabase's email settings (section 7). Zeffy sends the receipts. |
| Import from Zeffy (Z-2), My tickets (Z-5) | 2 | come on at Launch 1 with `ZEFFY_API_KEY`, which Launch 1 needs |
| **Classifieds** (K-1 to K-4) | 2 | **nothing: always on.** The header and footer link them as soon as `develop` reaches `main` |
| Venue pages (V-3) | 2 | **nothing: always on.** A venue has its page once it has a web address in the Studio (section 15.5) |
| Renewal reminders and lapsed notes (E-2), listing expiry reminders, **and** the nightly Zeffy reconciliation and check/cash retries | 2 for the emails, 1 for the reconciliation | one switch for all of them, `CRON_SECRET` |
| Newsletter signup box on the home page ([decision 0041](../decisions/0041-board-prelaunch-feedback.md)), My Account's email switches, member group sync | 1, if MailerLite is ready; otherwise any day after | `MAILERLITE_API_KEY` (section 15.1). Until it's set, the home page has no box |
| Member gig submissions (N-1 to N-3) | 1, with the board's changes ([decision 0046](../decisions/0046-member-events-on-with-board-release.md)) | `SANITY_API_WRITE_TOKEN` (section 15.3) |
| Venue directors (V-2 to V-4, decision 0030) | 2 | the Roles screen's **Venue directors** section: **nothing, always on** for administrators once `develop` reaches `main`. A director's **Add an event**: `SANITY_API_WRITE_TOKEN`, with member gig submissions (section 15.3). Until then a link does nothing |
| ClubExpress member import | 1 if the export arrived by Dec 4, otherwise 2 | backlog G-2, a human step (section 15.4) |

**Decide** before the launch:

1. **Classifieds in Launch 1?** Either they ship with Launch 1 (then Kelly needs an account and
   the Moderator role, step 5.6; posters' and visitors' messages go out through Resend; listing
   expiry reminders need `CRON_SECRET`), or the factory makes a small change that hides them until
   Launch 2. Ask before launch day's merge (step 11.3). Until then the test site shows them.
2. **`CRON_SECRET` at Launch 1?** It turns on every daily job at once (README, "Daily jobs"): the
   nightly Zeffy reconciliation (payments whose webhook was missed are applied the next morning;
   it reads at most 30 days back), the nightly retry of check and cash payments Zeffy refused,
   status updates, listing expiry and deletion, the deletion of former members' records and of
   payments with no member (decisions 0033 and 0034), **and** the
   renewal reminders and lapsed notes that decision 0002 puts in Launch 2. Recommended: set it at
   Launch 1, once section 8 is done, because the reconciliation and the retries are part of Launch
   1's payments (decision 0007). If no ClubExpress members are imported yet, nobody is due a renewal
   email for months. If they are, go through step 15.2 first. If it waits, nothing deletes the
   payment webhook's stored deliveries, which hold the buyers' details (donations and tickets too):
   the reconciliation deletes them after 30 days (`lib/zeffy/reconcile.ts`, step 5). Nor former
   members' records, 5 years after their membership ended: with members imported from ClubExpress,
   the first can be due within weeks (step 15.4). Nor does anything delete expired
   classifieds listings, which the privacy policy says happens 30 days after they expire (decision
   0029): the first would be due 90 days after a listing goes live.
3. **Rollback and HSTS** (step 11.2): check whether the old site serves HTTPS on all its names.
4. **Email volume** (step 7.3): Resend's free plan sends 100 emails a day, sign-in emails
   included. Launch-day sign-ins may need a paid month (a money decision, architecture
   "Known gotchas").
5. **Who sends renewal reminders**, Zeffy or the site (step 8.6). Never both. Zeffy's reach only
   members who paid on Zeffy or were added to its form by hand, so members imported from
   ClubExpress would get none.
6. **The ClubExpress import** (section 15.4): Launch 1 or Launch 2, depending on the export.

## 2. Timeline

Decision 0002's critical path. If an item slips, Parker re-decides the launch date; it never moves
silently.

| Needed by | Item | Where in this runbook |
| --- | --- | --- |
| Dec 1 | Stripe account and verification. **Replaced by decision 0007:** the Society's Zeffy account and Zeffy's Stripe verification, which takes days | 3, 8.1 |
| Dec 2 | Design Approval. Approved on Dec 8 ([decision 0023](../decisions/0023-design-approval-d4.md)) | — |
| Dec 3 | Production accounts: Supabase, Sanity, Netlify, Resend (Society-owned) | 3 |
| Dec 4 | Content (logo, photos, About, board list, volunteer roles, events, venues, sponsors) and the ClubExpress export | 6.5, 15.4 |
| Dec 8 | Domain and DNS access, for all three domains (the GoDaddy call with Diane): the Resend records on the primary domain, and the website's records for launch day on each | 7.1, 11.1 |
| Once the whole set is on `develop` | The board's changes on the test site ([decision 0041](../decisions/0041-board-prelaunch-feedback.md)) | 9.3 |
| After that (was Dec 9) | Content freeze; launch rehearsal | 9.4 |
| **Jan 7, 2027 at the latest,** sooner if possible (decision 0041; was Dec 10–11) | Launch (a human gate) | 10, 11, 12 |

## 3. Accounts

Every account is the Society's. Creating or changing one, its plan or its billing is a human gate
(Money and accounts).

| Service | Plan | Needed for | Check |
| --- | --- | --- | --- |
| Supabase | Pro: free projects pause after a week idle and have no backups (architecture) | sign-in, members, payments | One production project in a US region. |
| Sanity | The non-profit plan: free, with Growth's features (decisions [0001](../decisions/0001-members-only-storage.md) and [0035](../decisions/0035-sanity-growth-during-trial.md)) | content; the private dataset for members-only content | Sanity approved the plan, and its coupon is active as of 2026-12-27 (confirmed by Parker), so Growth is no longer paid for. The plan changed, so run step 6.4's check again. A downgrade to Sanity's Free plan would still make the private dataset public. |
| Netlify | The `obs-platform` site on Parker's team, until it moves to a Society account ([decision 0010](../decisions/0010-netlify-site.md)) | hosting | On Netlify's free plan each production deploy uses 15 of the month's 300 credits, and at zero every site pauses. Every variable change needs a deploy, so make changes in batches. |
| Resend | The Society's account; the sending domain is added (decision 0027) | sign-in and site emails | Free plan: 100 emails a day (step 7.3). |
| Zeffy | The Society's account; the membership form is built ([decision 0026](../decisions/0026-zeffy-campaigns-as-built.md)) | memberships, tickets, donations | Zeffy's Stripe verification is finished (step 8.1). The organization owner can open **Settings → Integrations**. |
| GoDaddy | The three domains and their DNS (decision 0032) | the website's records on all three, the email records on the primary only | Someone on the call can sign in to the account, or accounts, that hold them. |
| MailerLite | The Society's account, on the Free plan (decision 0031) | newsletters; the home page's signup box | Section 15.1. Its sending domain shows **Authenticated**. |

No Stripe account is used at launch: decision 0007 replaced the Stripe live switch with section 8,
and nothing in the site reads a Stripe key.

## 4. Production environment checklist

### 4.1 Netlify's environment variables

Netlify → the site's configuration → **Environment variables**. The list comes from
`lib/env/schema.ts` and the README's "Environment variables" table.

- **Production only.** Netlify gives a new variable one value for every deploy context unless you
  choose a different value for each: do that, and fill in **Production** alone. The develop deploy
  runs code that isn't on `main` yet, so it never gets the Supabase, Sanity or Zeffy values.
- **Until launch, Production is the test site.** It takes the values below, except `SITE_URL` and
  `ALLOW_SEARCH_ENGINES` (step 9.1).
- **Scopes:** all of them (the default). Netlify offers scopes on Pro teams only; if they're there,
  keep **Builds** and **Functions** ticked. The build checks every value it can see, and the proxy
  (an edge function) reads `SUPABASE_SECRET_KEY`.
- **Secrets:** tick **Contains secret values** for every variable marked secret below.
- **Rotating `SUPABASE_SECRET_KEY`:** sign-in and the session refresh use it on every request, so a
  deleted or wrong key stops everyone signing in. Rotate new key first: create it (Project Settings
  → API Keys), set it in Netlify, deploy, check a sign-in, then delete the old key.
- **A change needs a deploy.** `NEXT_PUBLIC_` values are built into the pages, and Netlify applies
  any change at the next deploy.
- **The build stops on a wrong value, not a missing one.** A value that is set but malformed, or
  half of the Supabase pair, stops the build with the variable named (never its value). A missing
  variable just leaves its feature off, except the two Sanity ones, which fall back to a
  placeholder project and the `development` dataset. So check each row below by hand, and let the
  rehearsal try each feature.
- **What the deploy sees:** after the deploy, open `/api/health` on it. It answers `true` or
  `false` for each service's variables below, never a value (README, "Hosting (Netlify)").
  `searchEngines` is whether robots.txt lets search engines in. `SITE_URL`, `CRON_SECRET` and
  `NEXT_PUBLIC_SANITY_DATASET` aren't in it.

| Variable | Launch 1 | Production value | From |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Set | `https://<project ref>.supabase.co` | Supabase: Project Settings (the project URL) |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Set | `sb_publishable_…` | Supabase: Project Settings → API Keys |
| `SUPABASE_SECRET_KEY` (secret) | Set | `sb_secret_…`, never the legacy `service_role` key, which can't pass on visitors' addresses (step 5.2) | Supabase: Project Settings → API Keys → Secret keys |
| `NEXT_PUBLIC_SANITY_PROJECT_ID` | Set | the Society project's ID | sanity.io/manage |
| `NEXT_PUBLIC_SANITY_DATASET` | Set | `production` | step 6.1 |
| `SANITY_API_READ_TOKEN` (secret) | Set | a token with the Viewer role | sanity.io/manage → API → Tokens |
| `SANITY_API_WRITE_TOKEN` (secret) | Set (Parker has) | an Editor token | section 15.3 |
| `SITE_URL` | Set | `https://primary.example.org`, the primary domain exactly, without `www` (step 11.4) | links in emails and the digest. robots.txt, the sitemap, link previews and the redirect from the other domains take it from the build. Until a production build has it, the other domains don't redirect, and search engines stay out whatever `ALLOW_SEARCH_ENGINES` says |
| `ALLOW_SEARCH_ENGINES` | **Launch day only** (step 11.3) | `true` | Lets search engines in: robots.txt then opens the public pages to them and names the sitemap. Unset or `false`, robots.txt turns them all away and the sitemap is empty (decision 0036). It counts only on the production deploy, as the build read it |
| `SHOW_BLOG` | **Not set**: the blog is hidden ([decision 0041](../decisions/0041-board-prelaunch-feedback.md)) | `true`, once the Society wants the blog | Shows the blog, as the build read it. Unset or `false`, every blog address and the Monthly digest screen say "not found" and nothing on the site links to them |
| `EMAIL_FROM` | Set (Parker has) | `noreply@mail.primary.example.org` ([decision 0005](../decisions/0005-resend-sending-subdomain.md)), the address only | Without it, or without `RESEND_API_KEY`, the site's own emails fail, and the log names the missing variable. Sign-in emails don't depend on them (step 7.2). |
| `RESEND_API_KEY` (secret) | Set (Parker has) | a key with sending access | Resend → API Keys |
| `CRON_SECRET` (secret) | **Decide** (section 1) | the output of `openssl rand -hex 32` on your own machine | |
| `ZEFFY_API_KEY` (secret) | Set | the organization's API key | Zeffy → Settings → Integrations |
| `ZEFFY_WEBHOOK_SECRET` (secret) | Set | `whsec_…` | the same dialog (step 8.4) |
| `MAILERLITE_API_KEY` (secret) | Once steps 1 to 4 of section 15.1 are done | a token of the Society's account | MailerLite → **Integrations** → **MailerLite API** → **Generate new token** |
| `SANITY_API_HOST_STAND_IN`, `MAILERLITE_API_URL_STAND_IN`, `ZEFFY_API_URL_STAND_IN`, `MAILPIT_URL` | **Never** | | Tests and local only. The build refuses any address but this machine's anyway. |

## 5. Supabase production project

### 5.1 Migrations

From a clone of the repository on your own machine (never the factory server), before every merge of
`develop` into `main`: the test site's first, its updates, launch day's and later releases.
`supabase db push` targets the local stack unless it's given `--remote`:

```bash
git switch develop && git pull              # what the merge is about to put on main
supabase login                              # your own Supabase account, in the browser
supabase link --project-ref <project ref>   # the production project
supabase db push --remote --dry-run         # lists the migrations it would apply; applies nothing
supabase db push --remote                   # asks once; answer y
supabase migration list --remote            # every migration now shows on both sides
```

A command that reaches the database asks for its password (Project Settings → Database), or takes
`--password`.

`develop` can move before you merge it. So after the merge, run the dry run once more from `main`,
and push anything it still lists. Ask the factory first if a migration removes or renames anything:
the older code runs until the merge's deploy is out.

The board's changes have three of those, so push that update's migrations right before its merge, no
sooner. Step 9.3.4 lists them in order, with what the older code can't do meanwhile and which can't
be undone.

**Never** against the production project:

- `--include-seed`: `supabase/seed.sql` is the synthetic fixture members, who share a published
  password.
- `supabase db reset --remote`: it wipes the database, then loads that seed.
- `supabase config push`: it would copy the local settings, such as the site URL
  `http://localhost:3000` and SMTP switched off, onto the project. Set Auth in the dashboard
  (step 5.2).

The migrations also make the members-only files bucket. The level mapping starts empty, because the
seed isn't run (step 8.3).

### 5.2 Auth settings

In the Supabase dashboard. The README section in brackets says why.

- [ ] **Authentication → URL Configuration:** Site URL = `https://test.example.com` for the test
      site, then `https://primary.example.org` at launch (step 11.6). Sign-in emails link to
      `{{ .SiteURL }}`, so one project sends links to one address at a time. Put the same address
      in **Redirect URLs**, and none of the other domains (decision 0032).
- [ ] **Authentication → Sign In / Providers → User Signups:** **Allow new users to sign up**
      off, **Allow anonymous sign-ins** off (README "Sign-in", No sign-ups).
- [ ] **Authentication → Sign In / Providers → Email:** **Confirm email** on, **Secure email
      change** on, **Secure password change** off, **Require current password when updating** off,
      **Minimum password length** 8 (README "Passwords" and "Changing the sign-in address").
      Confirm email must be on before `ZEFFY_API_KEY` is set: My tickets and the email switches
      trust the session's address.
- [ ] **Prevent use of leaked passwords** on: a Pro feature, under Authentication → Attack
      Protection or the Email provider's settings, depending on the dashboard
      (docs/security-review.md).
- [ ] **Authentication → Emails:** SMTP settings (step 7.2), and the templates: paste the subject
      and HTML of `supabase/templates/magic-link.html` into **Magic link** and of
      `email-change.html` into **Change email address**. Turn on the **Email address changed**
      security notification with `email-changed.html`. The subjects are in
      `supabase/config.jsonc` (`auth.email.template` and `auth.email.notification`).
- [ ] **Authentication → Rate Limits:** turn on **IP address forwarding** (off for new projects;
      README "Sign-in", Rate limits per visitor), and set the email limit (step 7.3).
- [ ] **Data API settings:** keep **Max rows** at 1000 or more. The members screen and its CSV
      export read members in pages of 1000 and would stop short at a lower setting.
- [ ] **Database → Extensions:** if `pg_graphql` is on, turn it off. The site uses only the REST
      Data API (docs/security-review.md).
- [ ] **Database → Backups:** daily backups are on (Pro keeps 7 days).

### 5.3 Check from outside

With the publishable key, which isn't secret:

```bash
curl -s https://<project ref>.supabase.co/auth/v1/settings -H "apikey: <publishable key>"
```

Expect `"disable_signup": true` and `"mailer_autoconfirm": false`. Then a sign-up with an address
of yours that isn't a member must be refused with 422 `signup_disabled`, and make no account:

```bash
curl -s -X POST https://<project ref>.supabase.co/auth/v1/signup -H "apikey: <publishable key>" \
  -H "Content-Type: application/json" -d '{"email":"<address>","password":"<long random text>"}'
```

### 5.4 The first administrator

Sign-ups are off, so accounts come from joining on Zeffy, the ClubExpress import, or the dashboard.

1. Authentication → Users → **Add user** → **Create new user**, with your own address and a
   password. Tick **Auto Confirm User**: an unconfirmed account can't get a sign-in link.
2. Sign in on the test site with that password (emailed links work once section 7 is done).
3. In the SQL Editor, give yourself the role (README, "Member profiles and staff roles"):
   `insert into public.user_roles (profile_id, role) select id, 'admin' from public.profiles where email = '<your address>';`

### 5.5 More people with roles

Each person needs an account first (step 5.4's first step, without the SQL). Then an administrator
gives roles at `/admin/roles` ([`roles.md`](../volunteer-guide/roles.md)). The board hasn't named
the administrators, the membership manager or the editors yet (board decisions, "People and
roles"): FILL IN. Editors also need a Studio sign-in (step 6.3).

### 5.6 Kelly, the classifieds moderator

Only if the classifieds ship (section 1): an account and the **Moderator** role
([`classifieds-moderation.md`](../volunteer-guide/classifieds-moderation.md)).

## 6. Sanity production project and content

### 6.1 The project and dataset

- [ ] The Society's project exists, on the plan in section 3. Never copy content from the
      development project: it's synthetic
      ([decision 0012](../decisions/0012-dev-sanity-project.md)).
- [ ] The `production` dataset is **private** (sanity.io/manage → Datasets).
- [ ] A **Viewer** token for `SANITY_API_READ_TOKEN` (API → Tokens). The Editor token waits for
      Launch 2.

### 6.2 CORS origins

sanity.io/manage → API → **CORS origins**: add each address that serves the Studio, with
**Allow credentials** ticked. For the test site that's `https://test.example.com`; at launch,
`https://primary.example.org` takes its place (step 11.6). The Studio never opens on the other
domains, so they don't go here (decision 0032).

### 6.3 Studio sign-in

Invite each editor to the project (Members, Editor role). Each signs in at `<site>/studio` with
their own account and checks that the Studio's content list opens. Giving the website's Editor
role doesn't do this for them ([`content-studio.md`](../volunteer-guide/content-studio.md)).

### 6.4 Is the dataset private? Check in this order

1. Publish one document that isn't members-only: any public page, or Site settings.
2. On your own machine, from a clone of the repository (after `pnpm install`):

   ```bash
   read -rs SANITY_API_READ_TOKEN && export SANITY_API_READ_TOKEN   # paste the Viewer token
   export NEXT_PUBLIC_SANITY_PROJECT_ID=<project id> NEXT_PUBLIC_SANITY_DATASET=production
   pnpm check:dataset
   ```

   `read -rs` keeps the token off the screen and out of the shell's history.

   Exit 0, "OK: … is private", means go on. Exit 2 before step 1 is expected, and exit 2 without
   the token proves nothing. **Exit 1 means stop**: the dataset is public. Make it private, check
   the plan, and run it again.
3. Only then publish members-only content.

Run it again after any plan change. Consider running it daily once the site is live (decision
0001).

### 6.5 Content before the freeze

The Studio is the source of each item ([`site-settings.md`](../volunteer-guide/site-settings.md)
and the rest of the [volunteer guide](../volunteer-guide/README.md)). Until an item is filled in,
its page shows a marked placeholder or leaves it out.

[`starter-content.md`](starter-content.md) fills in part of this list with one import, and adds
sample events and posts for the test site. They're deleted before launch, and so is the content
the board demo left there, its sponsors included (step 9.5). Enter the Society's content as new
documents, never by editing one of those.

- [ ] **Site settings → Home page:** the headline, introduction and photo, and the **About page**
      (decision 0041): the Society's own, from the Pages item below. The home page shows its first
      text and photo. Until one is chosen, it shows the sentence about the Society instead.
- [ ] **Site settings → Footer:** the **Contact email** is the Society's email with the spelling
      Parker gave, in place of the older address (decision 0032). Also the sentence about the
      Society, the mailing address and the phone number. FILL IN: the board hasn't sent them.
- [ ] **Site settings → Social links** (board decisions, "The current site").
- [ ] **Site settings → Membership:** the benefits table; the **Zeffy membership form** address
      (step 8.2); **Zeffy sends renewal reminders** (step 8.6).
- [ ] **The levels changed (decision 0041),** and the Studio marks everything saved for Band or
      Business with a warning. Until it's saved again, the site counts Band as Artist and Business
      as Sponsor, so nothing members-only opens up.
  - In **Site settings → Membership**, tick every benefit's levels again. Booking contacts and
    posting gigs are for every level now, and pre-sales are for Sponsor.
  - Add the benefit **Listing in the public Artist Directory**, for Artist only.
  - In **Site settings → Member perks**, tick each code's levels again.
  - Do the same on each page, post and event that shows **Only some membership levels**.
- [ ] The sponsor form's **Share** address, in **Site settings → Membership → Zeffy sponsor
      form**, once the sponsor campaign is built (decision 0026). The field takes Zeffy addresses
      only. Until it's set, the Join page's Sponsor card shows a marked placeholder instead of its
      button: the exception in section 10.
- [ ] **Site settings → Member perks:** the member code and the Sponsor code. The Society provides
      them, and whoever checks codes at the merch table and the door needs the same ones.
- [ ] **Site settings → Volunteer sign-ups:** the **Volunteer coordinator's email**, the
      coordinator's own address or a shared Society one. FILL IN.
- [x] **Site settings → Donate page** (backlog P-6): done in production on 2026-12-26 (Parker,
      Discord). The **Zeffy donation form** is set, and its embed works on `/donate`. **Where your
      gift goes** reads: "The Ozark Blues Society is a 501(c)(3) nonprofit organization, and gifts
      are tax-deductible to the extent allowed by law." The 501(c)(3) status is confirmed. While the
      **Introduction** is empty, the page shows its built-in sentence. The donation form keeps
      Zeffy's own thank-you page: set no redirect on it, because a redirect would open inside the
      frame (decision 0027).
- [ ] **Site settings → Donate page → PayPal donation link** (decision 0041): the Society's own,
      which Parker has. The page then offers PayPal under the Zeffy form; until it's set, it doesn't
      mention PayPal. After publishing, select **Give with PayPal** on `/donate` and check that it
      opens the Society's donation page on PayPal.
- [ ] Pages: About & Volunteer, and any other page the menus link to. Contact, the privacy policy
      and the terms of use come with the site (backlog P-7): Contact shows the footer's details
      above. The policy tells people to send requests about their information to the footer's email
      address, so that can't stay empty. The legal text has the Society's answers (decision 0029),
      and two parts of the terms still wait for the Society's lawyer (section 10).
- [ ] Events, venues with their directory entries, sponsors (one Sponsor tier until the tiers
      arrive, board decisions §8), the board list. Blog posts can wait: the blog is hidden (decision
      0041).
- [ ] **The venue directory is for members only (decision 0041),** and its entries have new fields:
      phone, contact name, and tick boxes for the notes.
  - Leave the page that shows it on **Everyone**, so visitors find the message with the link to
    join. Its introduction mustn't promise visitors the list.
  - On an entry of the Society's from before December 30, 2026: tick its **Notes**, and tick
    **Other** to keep the text it has. The Studio also warns of unknown fields there: open
    **Developer info** and select **Remove field** for `capacity`, `pay` and, in the booking
    contact, `email`. The website shows none of them. Then publish the entry.

### 6.6 Live updates and draft mode

The first deploy with Sanity settings is the first time these run on Netlify (decision
[0008](../decisions/0008-cache-components.md)). On the test site:

1. Open a page in one browser tab, and publish a small change to it in the Studio in another. The
   open page shows the change by itself within a few seconds. If it doesn't, check its address in
   the CORS origins (6.2). Then close the page, publish another change, and open the page again
   after a minute: it shows that one too. A change to a menu, the footer or the Contact page's
   details can take half an hour, and then a second load of the page.
2. Open a draft in the Studio's Presentation tool: the page shows the draft.

## 7. Email: Resend and email authentication

### 7.1 The sending domain

Follow [`resend-dns-records.md`](resend-dns-records.md): the domain `mail.primary.example.org` in
Resend, its records in the primary domain's DNS in GoDaddy (Parker adds them himself, decision
0027), until Resend shows it **Verified**. Until then Resend sends only from
`onboarding@resend.dev`, to test addresses, so members would get no sign-in emails. The site sends
nothing from the other two domains, so they get no Resend records (decision 0032).

### 7.2 Supabase sends its emails through Resend

Authentication → Emails → **SMTP settings** (README, "Sign-in emails through Resend"):

| Setting | Value |
| --- | --- |
| Host | `smtp.resend.com` |
| Port | `465` |
| Username | `resend` |
| Password | a Resend API key with sending access |
| Sender email | `noreply@mail.primary.example.org` |
| Sender name | `Ozark Blues Society` |

**Check** (in place of the factory's local test, op-0vy.2, which can't run: the Resend key never
goes on the factory server, decision 0027): once Resend shows the domain Verified,
ask for a sign-in link on the test site for your own account. It arrives from
"Ozark Blues Society", with the Society's logo at the top, and its link opens the test site.
In Gmail, open it, choose **⋮** → **Show original**, and check that SPF and DKIM both say `PASS`.

### 7.3 How many emails

Turning on custom SMTP sets Supabase's email limit to 30 an hour. Past it, no sign-in email goes
out that hour, while the form still says "Check your email", and the site logs
`A sign-in link wasn't sent (Supabase email rate limit)`. Set **Authentication → Rate Limits** for
a busy sign-in day, but no higher than Resend's plan can send: the free plan sends 100 emails a day
in all, site emails and sign-in emails together.

**Decide:** a paid Resend month for launch week (architecture, "Known gotchas").

### 7.4 What isn't in Launch 1

MailerLite's records and DMARC
([`mailerlite-and-dmarc-dns-records.md`](mailerlite-and-dmarc-dns-records.md)): the site's own email
doesn't need them. They come with the home page's newsletter box, at launch or after (section 15.1).
The site sends no receipts: Zeffy does (decisions 0007 and 0022).

## 8. Payments go live: Zeffy

This section replaces the "Stripe live switch" (decision 0007). Zeffy has no test mode, so the
first real check is step 8.7. The Zeffy keys go on Netlify only.

### 8.1 Zeffy's Stripe verification

Until it's finished, Zeffy refuses the site's writes with 403 `organization_not_verified`: check
and cash payments recorded on the members screen stay "not in Zeffy yet" (retried nightly if
`CRON_SECRET` is set), and contact updates fail.

### 8.2 The membership form

Built by Parker (decision 0026) with the rates **Individual**, **Band** and **Business**. Sponsors
get their own campaign, still to come.

- [ ] Rename the **Band** rate to **Artist** (decision 0041). Edit that rate, don't make a new one:
      the site knows a rate by its ID, whatever its name. The Join page tells members to choose
      **Artist** on the form. Nobody has checked yet that a renamed rate keeps its ID: step 8.7.12
      shows it.
- [ ] Take the **Business** rate off the form, so nobody can buy it: on its card, select the eye
      icon (**Hide from sales**), then **Save & exit**. Don't delete it: Zeffy
      [can't bring a deleted rate back](https://support.zeffy.com/hide-schedule-or-delete-a-ticket-rate-or-item-ol1b9).
      The site gives no level for it: a payment for it would wait on the review list, for an
      administrator to settle with the buyer.
- [ ] Add the age rule to the form's description, under **Describe your Membership**, because people
      can open the form without seeing the website (decision 0041): "Members must be 13 or over, and
      members under 18 need a parent's or guardian's permission."
- [ ] Ask Artists whether they want to be in the public Artist Directory (decision 0041). Edit the
      form → **Questions** → under **Member info**, add a new question. Copy these words as they are,
      because the site knows the question and the answers by them:
  - The question: "Do you want a listing in our Artist Directory? It's public: anyone can see it,
    with the contact details you put in it."
  - Its type: multiple choice with a single answer. The choices: "Yes, list my act" and "No, leave
    me out".
  - **Required question** stays off. With it on, Zeffy would refuse the check and cash payments that
    the website records there for Artists, which don't answer it.
  - Untick **Ask for all ticket types**, and pick the **Artist** rate only.

  An Artist who leaves it blank decides on My Account. Nobody is listed before they fill in their
  listing there. Step 8.7.12 checks that the site reads the answer.
- [ ] Its **Share** address goes in production **Site settings → Membership → Zeffy membership
      form**. Until then `/join` shows a placeholder instead of the Join buttons.
- [ ] **Redirect to your own thank-you page** (edit the campaign → **Advanced settings** → **More
      options**): `https://test.example.com/join/thanks` for the test site, then
      `https://primary.example.org/join/thanks` (step 11.6). Leave **Apply to all my campaigns**
      off: the donation form keeps Zeffy's own page (section 6.5).

### 8.3 The level mapping

A payment buys a rate, not a level. Before the first real payment, an administrator opens
`/admin/payments`, and under **Level mapping** uses **Add a rate** for each rate: the campaign
ID, the rate ID and its level ([`payment-review.md`](../volunteer-guide/payment-review.md)).

| Campaign | Rate | Level |
| --- | --- | --- |
| The membership form | Individual | Individual |
| | Artist (built as Band) | Artist |
| The sponsor campaign, once built | each sponsor tier | Sponsor |

The membership form's campaign ID and its two rate IDs are in the repository (decision 0026):
`ZEFFY_LEVEL_MAPPING` in `lib/zeffy/level-mapping.ts`, the same rows that the "Zeffy level
mapping" section of `supabase/seed.sql` loads locally. Copy them from there; this runbook doesn't
repeat them. The seed is never run on production (step 5.1), so **Add a rate** is how they get
there. A payment on a rate that isn't mapped waits on the review list. If the rates were added before
decision 0041, there's nothing to change: its migration (9.3.4) turns Band into Artist and removes
the Business row.

### 8.4 The keys and the webhook

Before the first real payment, like the level mapping (8.3):

1. In Zeffy, **Settings → Integrations** (the organization owner), set up the webhook. The
   endpoint is `https://test.example.com/api/zeffy/webhook` for the test site, then exactly
   `https://primary.example.org/api/zeffy/webhook` (step 11.6), and the events are
   `payment.completed`, `payment.created`, `payment.updated` and `payment.deleted`. The site uses
   no `contact.*` events.
2. From the same dialog, put the API key in Netlify's `ZEFFY_API_KEY` and the webhook's signing
   secret (`whsec_…`) in `ZEFFY_WEBHOOK_SECRET`, then deploy. Both are needed: without the secret
   the webhook answers 503, and without the key `payment.updated` and `payment.deleted` wait,
   because the site reads the payment again.
3. If the signing secret is ever regenerated in Zeffy, the old one stops at once: put the new one
   in Netlify and deploy straight away.

Zeffy retries a failed delivery for 3 days, so a delivery missed while a step is half done comes
again.

### 8.5 Receipts

Zeffy sends the payment receipt. Step 8.7 checks it arrives; if it doesn't, look at the receipt
settings in Zeffy's dashboard.

### 8.6 Renewal reminders: Zeffy's or the site's

Zeffy's membership form has two reminders of its own, the **Yearly membership expiration
reminder** and the **Yearly membership auto-renew reminder** (Campaigns → edit the membership form →
**Set up automated communications**; 30 days before by default). They must match **Site settings →
Membership → Zeffy sends renewal reminders**: switch off (the default) means both of Zeffy's off;
switch on means both on. Otherwise members get two reminders, or none
([`membership-emails.md`](../volunteer-guide/membership-emails.md)). Recheck whenever the switch
changes, and before `CRON_SECRET` is set.

### 8.7 The live check (decision 0007)

On the test site (decision 0007's "staging"), after 8.3 and 8.4. Use addresses of your own, never a
member's. Zeffy has no test mode, so these are real payments, refunded afterwards. At checkout,
choose **Other** for Zeffy's own contribution and enter 0: a refund doesn't give that back.

**Joining as a new member**

1. Use an address of yours that has no account on the site (with Gmail, adding `+obs` before the
   `@` makes a new address that reaches the same inbox). Signed out, open `/join` → **Join as
   Individual** → on Zeffy's form, pay with that address, auto-renew ticked.
2. Zeffy brings you back to `/join/thanks`: "We'll email you as soon as it's confirmed."
3. Within a few minutes Zeffy's receipt arrives, and one welcome email from "Ozark Blues Society",
   whose sign-in link signs you in. If no welcome email comes, stop and do step 8.8. If nothing
   waits there, tell the factory what Zeffy's webhook log shows for the payment. The site applies
   only payments whose category starts with `membership`, capitals or not (decision 0026, item 3).
   Even if the email comes, tell the factory the `campaign_category` that log shows for the payment:
   decision 0026 left this first real payment to confirm it's `membership`.
4. My Account shows Individual, an end date a year from today and **Auto-renew: On**. The
   member's page on `/admin/members` lists the Zeffy payment.
5. At `https://www.zeffy.com/login`, signed in with the paying address, **My transactions** shows
   **Update payment method** and **Cancel Renewal**
   ([decision 0022](../decisions/0022-zeffy-receipts-and-manage-link.md)). Press **Cancel Renewal**.
   Within a few minutes My Account should show **Auto-renew: Off**. If it doesn't, tell the factory
   what Zeffy's webhook log shows for that payment (a `payment.updated` delivery, or nothing), and
   check the nightly path (step 11.7). If you can, also tell the factory the
   payment's `status` and `recurring.status` in Zeffy's API now: the review list's **Process
   again** expects `stopped` after a cancelled renewal.
6. Change the test member's phone on My Account to a US format such as `(479) 555-0123`. The Zeffy
   contact shows it, and the function log has no "Upserting the Zeffy contact … failed" line. If
   that line names `invalid_parameters` on `phone_number`, Zeffy refuses the format: tell the
   factory.
7. Refund the payment in full in Zeffy. Within a minute it's on `/admin/payments` as a refund.
   The membership isn't removed automatically (decision 0007): close the flag as
   [`payment-review.md`](../volunteer-guide/payment-review.md) says.

**A donation** (decision 0027)

8. On `/donate`, give a small amount through the form in its frame. Zeffy's own thank-you page
   shows inside the frame, and Zeffy's receipt arrives. The site ignores the payment: a donation
   never shows on `/admin/payments`. Refund it in Zeffy.

**Optional**

9. Renewing while signed in: as the test member, open `/join` and pay for Individual again.
   `/join/thanks` says **Your membership is confirmed** within seconds, and My Account's end date
   moves a year on. Refund it too, and close its flag.
10. Record a cash payment for the test member on their `/admin/members` page. It should show as in
    Zeffy, which proves Zeffy accepts the site's writes. Zeffy emails its confirmation to the
    member's address. If you delete it in Zeffy afterwards, expect it on the review list.
11. A test ticket sale on Zeffy with an add-on, an early-bird price and, if Zeffy offers one, a
    ticket type with variants. Give it a description with two paragraphs, a bulleted list, a bold
    word, a link and an "&".
    - In the Studio, **Import from Zeffy** makes it a draft event. Its description keeps the
      paragraphs and the bullets, drops the bold and the link, and shows "&", not `&amp;`. If the
      bullets come out as plain paragraphs, tell the factory: a small fix is ready for that case.
    - Add a venue and a category, publish, and open the event: **Buy tickets** opens the sale on
      zeffy.com in the same tab, and the prices match Zeffy's form. If a ticket type's variants
      show as separate prices, tell the factory.
    - Buy one ticket as the test member, typing the address with a capital letter at checkout.
      Within a minute My Account → **My tickets** lists it, with a link to its receipt. Change the
      test member's phone again: Zeffy still has one contact for the address, with the new phone.
    - Refund the ticket, delete the event, and archive the sale in Zeffy.

**Joining as an Artist** (decision 0041)

12. The question about the Artist Directory (8.2). With another address of yours that has no
    account, join as in step 1, but as **Artist**, with auto-renew unticked, and answer "No, leave me
    out". The welcome email says "You asked us to leave you out of our public Artist Directory", and
    on My Account the **Your artist listing** card says **Opted out**. If the email says instead that
    the directory is public, the site didn't read the answer: tell the factory the question and the
    answer as Zeffy's webhook log shows them.

    If no email comes and the payment waits on `/admin/payments` as **Rate not in the level
    mapping**, Zeffy gave the renamed rate a new ID. Copy the rate ID from the payment's card first:
    it's the new one. Then choose **Artist** there and select **Add the rate and apply the payment**.
    Under **Level mapping**, remove the Artist rate with the other ID: with two, the site can't add
    Artists' check and cash payments to Zeffy. Tell the factory the new rate ID.

    Last, select **Opt back in** on the card and fill in the listing, with a photo. It's in the
    Artist Directory (`/artists`), and **Hide** on `/admin/artists` takes it out again. Then refund
    the payment and close its flag, as in step 7.

Keep the test account: the smoke tests use it (section 12), on launch day too. Steps 9.5 and 11.8
delete the tests. Don't delete an account under Authentication → Users: its payments would stay on
record without a member.

### 8.8 When a payment doesn't reach the site

The site stores each event Zeffy sends, answers 200, and only then processes it. So Zeffy's webhook
log shows a delivery that worked even when the processing failed, and Zeffy doesn't send that event
again. The site keeps it, and tries again whenever another event arrives and in the daily job
(11.7), up to 12 times in all.

1. In Supabase's SQL Editor, list the events that still wait, or that the site couldn't read, and
   why:

   ```sql
   select id, type, attempts, received_at, processed_at, last_error
   from public.zeffy_events
   where processed_at is null or last_error is not null
   order by received_at;
   ```

2. Fix what `last_error` names. If it says `permission denied for table …`, the project is missing a
   migration: run them (5.1). They work at once, without a deploy. Until the board's changes are on
   `main` (9.3), run only the first of theirs, because the rest break pages until their deploy is
   out: in place of 5.1's first line, `git switch --detach 71d180f`. For any other error, send the
   factory these rows, without any email address they name. A row with a `processed_at` date is a
   payment the site couldn't read. It won't be tried again, so send that one to the factory too.
3. If an event's `attempts` is 12, the site has given up on it. Once the cause is fixed, give it its
   tries back:

   ```sql
   update public.zeffy_events
   set attempts = 0
   where processed_at is null and attempts >= 12;
   ```

4. Make another event arrive. The donation of step 8.7.8 does that: the site ignores the donation
   itself, but processes what waits, oldest first, 10 events at a time. If more wait, do it again.
   If `CRON_SECRET` is set, **Run now** on the daily job (11.7) works too.
5. A minute later, step 1 no longer lists the ones that waited. The payment is on the member's page
   under `/admin/members`, and the welcome email has arrived. Go on with the live check.

## 9. The test site

Until launch, the production deploy is the test site, at a temporary domain of yours (decision
0036). It runs on the Society's own accounts and its real sending domain, so launch day changes
little but the addresses (steps 11.3 to 11.6). It takes the place of a rehearsal on the develop
deploy, which stays unconnected.

- **What happens on it is real.** Whoever pays on the membership form gets an account, and a welcome
  email that links to the test site. So until launch, only you pay, with addresses of your own (step
  8.7). Keep a list of those accounts and payments: they're cleared out before launch (step 9.5).
- **It has no password.** Anyone who has the address can open it.

### 9.1 Put it up, in this order

Each merge into `main` is a production deploy, which uses 15 of the free plan's 300 Netlify credits
a month. No other step uses any, and a changed variable waits for the next deploy. So make every
setting first, then merge once.

1. **The domain, in Netlify.** Domain management → **Add a domain** → **Add a domain you already
   own** → `test.example.com`, with an external DNS provider. Netlify calls it the site's **primary
   domain** until step 11.4, which adds the Society's domains. Don't add those yet.
2. **Its DNS record, where your domain's DNS is.** One CNAME: name `test`, value the site's own
   Netlify address, `<site>.netlify.app` (Netlify shows it under **Pending DNS verification**). If
   your provider offers to proxy the record, as Cloudflare does, turn that off, or Netlify can't
   issue the certificate. DNS can take hours: go on meanwhile.
3. **Supabase** (section 5). The migrations, from `develop` (5.1), the settings (5.2) and the check
   from outside (5.3). Under **URL Configuration**, the Site URL and the only Redirect URL are
   `https://test.example.com`.
4. **Sanity** (section 6). The private dataset and its Viewer token (6.1), and the CORS origin
   `https://test.example.com` with **Allow credentials** (6.2). Then the starter content
   ([`starter-content.md`](starter-content.md#import-it)) and the dataset check (6.4).
5. **Email** (section 7). The sending domain is **Verified** (7.1) and Supabase sends through it
   (7.2). Nothing here changes at launch.
6. **Zeffy** (section 8). The membership form's thank-you page is
   `https://test.example.com/join/thanks` (8.2), and the webhook's endpoint is
   `https://test.example.com/api/zeffy/webhook` (8.4). Zeffy takes only public addresses there, so
   if it refuses this one, wait until the DNS record works. Zeffy's own renewal reminders match the
   site's switch (8.6).
7. **Netlify's variables** (4.1), for **Production** only: every row marked **Set**. On the test
   site:
   - `SITE_URL` is `https://test.example.com`.
   - `ALLOW_SEARCH_ENGINES` stays unset, which keeps search engines out.
   - `CRON_SECRET` can be set already, if you want it at Launch 1 (section 1). Netlify runs the
     daily job on the production deploy only, so this is the one place to try it before launch (step
     11.7).
   - `MAILERLITE_API_KEY` can be set already, once steps 1 to 4 of section 15.1 are done. The site
     then uses the Society's real MailerLite account, so sign up with addresses of your own only.
8. **Merge.** Open a pull request from `develop` to `main`, wait for CI, and merge it with **Create
   a merge commit** (step 11.3 says why). Netlify builds the test site. If the build stops, its log
   names the variable to correct. A failed build uses no credits: correct it, then **Deploys** →
   **Trigger deploy**.
9. **Check it** (step 9.2).
10. **Then, on the site itself:** the first administrator (5.4), the level mapping, before anyone
    pays (8.3), and the editors' Studio sign-in (6.3). Real content goes in as it arrives (6.5).

### 9.2 Check it

On your own machine:

```bash
site=https://test.example.com
curl -s $site/api/health; echo
curl -s $site/robots.txt
curl -s $site/ | grep -o 'og:image" content="[^"]*'
curl -s -o /dev/null -w '%{http_code}\n' -X POST $site/api/zeffy/webhook
```

| Check | Expect | Otherwise |
| --- | --- | --- |
| `/api/health` | `true` for all but `searchEngines` and, until its key is set, `mailerlite` | that variable is missing, or isn't set for Production |
| `/robots.txt` | `Disallow: /` and no `Sitemap` line | search engines are let in: remove `ALLOW_SEARCH_ENGINES` |
| `og:image` | an address that starts with `https://test.example.com/` | `SITE_URL` is wrong |
| the webhook | `400`: it's there, and refuses a message Zeffy didn't sign | 503: `ZEFFY_WEBHOOK_SECRET` isn't set. 301: `SITE_URL` is another address |

If `curl` can't connect, the DNS or the certificate isn't ready (Domain management → **HTTPS**).
Meanwhile the same checks work on the site's Netlify address. A corrected variable needs another
deploy (**Trigger deploy**, 15 credits).

After the next push to `develop`, check that the develop deploy's `/api/health` still says `false`
for `supabase`, `sanity` and `zeffy`. If it doesn't, a variable was set for every deploy context
(4.1).

### 9.3 Update it

When `develop` has something new to try, run the migrations (5.1), then merge as in step 9.1.8. Each
merge is one deploy, so let changes collect. What editors publish in the Studio shows without one.

**The next update is the board's changes** (decision
[0041](../decisions/0041-board-prelaunch-feedback.md)), in one merge, the new look included
(decision [0042](../decisions/0042-new-look.md)). Do these steps in this order, on the test site,
before launch day, which needs a deploy of its own anyway (11.3). If launch day's merge carries them
instead, step 5 is 11.3, and steps 8 and 9 wait until 11.6 is done: from 11.3 on, the test site's
address leads to the old site, so the new one doesn't hear from Zeffy and its Studio doesn't open.

**Two things can't be undone:** the three migrations marked **No** in step 4, after which the site
can't go back to an earlier deploy (section 14), and the venue details you remove in step 9.

Before the merge:

1. **Wait until the factory says the whole set is in.** That includes the wording you approved for
   the privacy policy and the terms (decision
   [0044](../decisions/0044-artist-directory-and-paypal-legal-wording.md)): they have to mention
   the Artist Directory and PayPal before the site offers them.
2. **Netlify:** nothing to set. `SHOW_BLOG` stays unset. If MailerLite is ready, do steps 1 to 4 of
   section 15.1 and set its key now, or the newsletter box needs a deploy of its own later.
3. **Open the pull request** from `develop` to `main`, and wait for CI. Check that Supabase →
   **Database** → **Backups** lists one from the last day: it's the only way back from step 4.
4. **Run the migrations** (5.1), right before you merge. One `supabase db push` runs them all, in
   this order. On January 2, 2027 there are seven, or six if the first is in already (step 8.8).
   If the dry run lists another, ask the factory first.

   | Migration | What it does | Until step 5's deploy is out | Can it be undone? |
   | --- | --- | --- | --- |
   | `20261226190000_service_role_grants` | Gives the site's server code the rights it needs | Nothing changes | No need |
   | `20261230021500_classifieds_three_categories` | Moves Merch listings to Gear and Street Team ones to Member Connect, which only members can read from then on | Nobody can send a listing in Merch or Street Team | **No:** nothing records which listings moved |
   | `20261230023000_individual_and_artist_levels` | Band becomes Artist. Business members and their payments become Individual. The Business rate leaves the level mapping | Artist members see "Not a member yet", and members who were at Business can't send a gig | **No:** only the $100 payments show who was at Business |
   | `20261230050000_artist_listings` | Adds the Artist Directory's table | Nothing changes | No need |
   | `20261230060000_artist_photos_by_link_only` | Limits who can open its photos | Nothing changes | No need |
   | `20261230080000_three_listing_photos` | Lets a listing have three photos | A listing doesn't open, nobody can send or remove one, and the moderation queue can't be shown | **No:** the older code can't work with it |
   | `20261230093000_artist_directory_answers` | Records when an artist opted in or out | Nothing changes | No need |

   They have to come before the merge: the new site says Member Connect is for members only, and
   it's these that keep its listings from everyone else. If one stops with an error, it has changed
   nothing, and the ones before it stay. Don't merge: send the factory the message. Once it's fixed,
   the same command goes on from there.
5. **Merge** straight after (9.1.8). Then run the dry run from `main`: it lists nothing (5.1).

Once the deploy is out:

6. **Check it** (9.2). A listing in the classifieds opens, **Artist Directory** is in the menu, and
   `/blog` shows the not-found page. If you set MailerLite's key in step 2, go on with steps 5 to 7
   of section 15.1.
7. **Zeffy,** before anyone pays: the first four boxes of 8.2. Rename the Band rate, hide the
   Business one, add the age rule, and ask Artists about the directory.
8. **Pay for an Artist membership** yourself (8.7.12). It tries step 7, the directory and hiding.
9. **The Studio.** Its new fields come with the deploy. All of it is in 6.5, and nothing
   members-only shows if it waits:
   - **The levels changed:** the Join page shows the benefits' old ticks until you tick them again.
   - **Home page → About page.**
   - **Donate page → PayPal donation link.**
   - **The venue directory:** the page's introduction, then each entry. **Remove field** deletes
     what's in it, and Sanity's history keeps that only for a while: copy out what you want to keep.
   - Text that mentions the blog. The site drops links to it by itself, but the words stay.
   - **Home page → Background photo.** The new look (decision
     [0042](../decisions/0042-new-look.md)) shows it in its own colors beside the headline, where the
     old one showed it faintly behind. Use the photo from the pictures the board's president
     approved: the factory knows which of the Society's it is. Drag the circle onto the players'
     faces. Don't name them anywhere: nobody has confirmed who they are.
10. **Supabase's sign-in emails:** paste the three templates again (the **Authentication → Emails**
    box of 5.2). Only their look changed: the new colors and a larger logo. Until then the old ones
    keep working, with a slightly different blue around the logo.

### 9.4 The rehearsal

After the content freeze:

- [ ] Step 9.1 is done, and with it sections 4 to 8, including the dataset check (6.4) and the first
      administrator (5.4). So is the update in 9.3.
- [ ] The sign-in email check (7.2), and the live updates and draft mode (6.6).
- [ ] The live check (8.7).
- [ ] The daily job, if `CRON_SECRET` is set (11.7).
- [ ] Every smoke test in section 12 except the domain and DNS ones.
- [ ] A person spot-checks the home page, an event, Sign in, My Account and the volunteer form with
      a screen reader (VoiceOver on a Mac or iPhone, NVDA on Windows): the headings and landmarks
      lists, and each error read out when a form is sent empty. Then the same pages with a Windows
      contrast theme on. The factory can't run these
      ([`accessibility-review.md`](../accessibility-review.md), Limitations).
- [ ] `/donate` with the real donation form, on a phone and a computer: the form shows in its
      frame, its longest step fits, and Tab moves through it. Step 8.7.8 makes the one real
      donation. Zeffy's bot check refuses the factory's headless browser, so a person has to look.
      The form works in its frame in production (Parker, 2026-12-26, step 6.5). Its longest step and
      Tab are still to check, on both.

### 9.5 Clear out the tests

After the rehearsal, and before launch day's merge (11.3). Start in Zeffy: the site makes a member
of whoever Zeffy says has paid, so a test payment that isn't refunded can bring its member back,
with another welcome email.

- [ ] **Test payments, in Zeffy.** Under **Payments**, each one is refunded in full: memberships,
      the donation and the ticket (8.7). No test membership still renews (8.7.5): Zeffy treats that
      and the refund as two steps. One left on would charge your card in a year and make the test
      member again. The test cash payment is deleted (8.7.10), and the test ticket sale archived
      (8.7.11).
- [ ] **Test members and their payments, on the site.** `/admin/members` lists every account. Delete
      the ones you made for a test, except the Individual test member that section 12 signs in as:
      that one goes in step 11.8. In Supabase's SQL Editor, with your own addresses in the list:

  ```sql
  do $$
  declare
    -- Every address the test members signed in or paid with, in small letters.
    addresses text[] := array['<address>', '<address>'];
    member record;
  begin
    for member in select id, email from public.profiles where email = any (addresses) loop
      delete from public.payments where profile_id = member.id;
      -- The site deletes a member 5 years after their membership ends (decision 0033).
      update public.profiles set expires_at = now() - interval '6 years' where id = member.id;
      if not public.delete_former_member(member.id, now()) then
        raise exception '% has a staff role, so nothing was deleted', member.email;
      end if;
    end loop;
    -- Their payments that no longer have a member.
    delete from public.payments
    where profile_id is null and lower(zeffy_details -> 'buyer' ->> 'email') = any (addresses);
  end $$;
  ```

  It can't be undone. It deletes each account with everything in it, or stops at an error and
  changes nothing. A mistyped address isn't an error, so check that `/admin/members` lists only
  the accounts that stay. If it says "permission denied", tell the factory: the daily job
  deletes former members the same way.

  If you can, wait until the last test payment is 3 days old. The daily job (11.7) asks Zeffy
  again for the payments of the last 3 days, so a refund deleted sooner comes back to
  `/admin/payments`, with no member. If one does, run the SQL again.
- [ ] **Test subscribers,** if MailerLite's key is set (15.1). In MailerLite, delete each address you
      signed up with on the home page, and each test member the SQL above deleted: the site takes a
      deleted member out of its groups, but they stay a subscriber, get the newsletter and count
      toward the plan's limit. The test member who stays goes in step 11.8.
- [ ] **The level mapping.** On `/admin/payments` it holds the rates in step 8.3 and none added for
      a test. Compare every campaign ID, rate ID and level with `ZEFFY_LEVEL_MAPPING` once more: a
      slip in a rate that the live check didn't pay for hasn't shown yet.
- [ ] **The sample content:**
      [Delete the samples before launch](starter-content.md#delete-the-samples-before-launch).
- [ ] **The board-demo content,** once the board has given its final look-and-feel approval. Parker
      decides when (decision 0039). The board demo on December 2, 2026 put 36 documents in the
      `production` dataset: made-up events, venues with their directory entries, posts and pages,
      and 8 sponsors with the sponsor tier they use. Their IDs don't start with `sample-`, so the
      step above leaves them in. The sponsors are the Society's real ones, from the old site, but
      they go too: enter the Society's sponsors as new documents (6.5), never by editing these.

  See what will go, in a clone of the repository, signed in to Sanity
  ([`starter-content.md`](starter-content.md#import-it), step 2):

  ```bash
  PROJECT="<project id>"
  DEMO='*[_createdAt >= "2026-12-02" && _createdAt < "2026-12-03" && _type in ["event", "venue", "directoryEntry", "post", "page", "sponsor", "sponsorTier"]]'
  pnpm exec sanity documents query "${DEMO}{_id, _type, title, name, _updatedAt}" \
    --project "$PROJECT" --dataset production --api-version 2021-06-07
  ```

  It lists everything the demo made except its pictures, which can stay, and Site settings, which
  must: it holds the Society's own settings now. Keep the API version: newer ones leave out
  unpublished edits, such as the one of the About page. An `_updatedAt` later than December 3 means
  someone has changed that document since the demo. If they turned it into something real, duplicate
  it in the Studio before you go on, give the copy its own **Web address** if it has one, and
  publish it.

  Delete them, in the same terminal:

  ```bash
  pnpm exec sanity documents delete --project "$PROJECT" --dataset production \
    $(pnpm exec sanity documents query "array::join(${DEMO}._id, ' ')" \
      --project "$PROJECT" --dataset production --api-version 2021-06-07 | tr -d '"')
  ```

  It says `Deleted 36 documents`, or as many as the list showed. It deletes all of them or none. If
  something real still uses one, such as a sponsor on the demo's tier, it stops with "cannot be
  deleted as there are references to it from" and that document's ID: give that one a tier or venue
  of its own, publish it, and run the command again. If the ID is `siteSettings`, the home page still
  shows the demo's About page: choose the Society's own in **Site settings → Home page → About page**
  (6.5) first. Then run the first command again: `[]` means they're gone.

  Last, take out what the demo left in Site settings:
  - **Member perks:** the two made-up codes that start with `SAMPLE-`, which members would see on
    My Account. Put the Society's codes in their place (6.5).
  - **Menus:** the **Venues** link, which goes to the demo's venue directory page. The Society's own
    directory page puts itself in a menu with its **Show in menu** setting.
- [ ] **Anything else made for a test:** the event from the test ticket sale (8.7.11), a
      members-only file, a listing from an account that stays.

Launch day clears the rest:

- Search engines are let in (11.3).
- Supabase's Site URL and redirect, Sanity's CORS origin and Zeffy's addresses move to the primary
  domain (11.6).
- The last test member and the temporary domain go (11.8).

## 10. Go/no-go

All of these before launch day's `develop` → `main` merge (step 11.3). Earlier merges only update
the test site.

- [ ] Every Launch 1 item in [`docs/backlog.md`](../backlog.md), and every Launch 1 fix filed since
      (the Foreman has the open list), is merged into `develop`, and CI on `develop` is green.
- [ ] The privacy policy and terms of use are approved by the Society, and their "for client
      review" marks are gone. Two are left, both on `/terms`: the refunds and "No guarantees". They
      wait for the Society's lawyer (decision 0029, items 7 and 11). Once Parker reports the answer,
      the factory applies it, takes the marks off and changes the page's "Last updated" date.
- [ ] The old site's addresses are in the redirects map (`lib/site/redirects.ts`, backlog P-7),
      in place of its placeholders (`/home`, `/contact-us`, `/membership`, `/calendar`, `/news`).
      The map lists paths, never a domain, so it works on all three domains (decision 0032).
      The list is still to come from Diane: FILL IN. If it doesn't come, collect the old site's
      addresses from its menus (and its `/sitemap.xml`, if it has one) before the cutover and give
      them to the factory.
- [ ] No public page shows a "Placeholder" box (`/join`, step 8.2; `/donate` and the volunteer
      form, 6.5; the home page), except the Join page's Sponsor option until the sponsor campaign
      is built (decision 0026).
- [ ] Resend shows the domain Verified (7.1).
- [ ] Someone can sign in to GoDaddy for all three domains, and step 11.1 is done for each.
- [ ] Zeffy's Stripe verification is finished (8.1), or Parker accepts that check and cash payments
      wait until it is.
- [ ] The level mapping holds the real rates (8.3).
- [ ] The rehearsal (step 9.4) passed.
- [ ] The tests are cleared out (step 9.5), and no test payment has come back to `/admin/payments`.
- [ ] The board has given its final look-and-feel approval, and the board-demo content is gone (step
      9.5, decision 0039).
- [ ] The home page's newsletter box works (15.1), or you've decided to launch without it: it can be
      switched on any day after.
- [ ] The migrations are in: step 5.1's dry run, from `develop`, lists nothing.
- [ ] `pnpm audit` shows nothing new in a package the site serves (docs/security-review.md,
      Dependencies).
- [ ] The decisions in section 1 are made.

## 11. Launch day

### 11.1 A day before: DNS

For each of the three domains:

1. In GoDaddy's DNS page for the domain, save a copy of every record, and of the **Forwarding**
   settings if the domain forwards somewhere: a screenshot or an export. That's the rollback copy
   (section 14). Keep it out of the repository.
2. Lower the TTL of the records step 11.5 changes (`@` and `www`) to 600 seconds (10 minutes), at
   least a day before the switch, so the switch and any rollback spread within minutes.

### 11.2 Before the switch: can the old site come back?

The site sends `Strict-Transport-Security: max-age=31536000`. A browser that has seen the new site
refuses plain HTTP on that name for a year. So pointing DNS back at the old site works only if the
old site serves HTTPS, with a valid certificate, on the same names:

```bash
for name in {,www.}primary.example.org {,www.}alias-one.example.org {,www.}alias-two.example.com; do
  curl -s -o /dev/null -w "$name: %{http_code}\n" "https://$name/"
done
```

A 000 means the name didn't answer over HTTPS. **Decide** if that's the primary domain, or a name
the old site answers on: accept that a rollback means fixing forward, or have the factory send a
short `max-age` (one day) for launch week and raise it afterwards (one line in `next.config.ts`,
plus its end-to-end test).

### 11.3 Merge and deploy

1. In Netlify (section 4.1), change two **Production** values, so that one deploy covers both:
   - `SITE_URL` to `https://primary.example.org`, in place of the test site's address. This has to
     happen before DNS moves: the site sends every other domain to `SITE_URL` with a 301 (step
     11.4), which browsers remember.
   - `ALLOW_SEARCH_ENGINES` to `true`. From this deploy on, search engines may list every public
     page, so the sample and board-demo content has to be gone first (step 9.5).
2. Open a pull request from `develop` to `main`. CI must pass (`main`'s ruleset requires it). If the
   board's changes aren't on the test site yet, this merge carries them: do section 9.3's steps too.
3. Merge it with **Create a merge commit**, not squash: a squash gives `main` commits that `develop`
   doesn't have, and the next `develop` → `main` pull request would conflict. With nothing to merge,
   use **Trigger deploy** in Netlify instead.
4. Netlify builds the production deploy. Check it on the site's own Netlify address (Domain
   management lists it): `/sign-in` answers 200, `/server/app/index.html` answers 404 (Netlify's
   Next.js adapter ran), and `/join` shows the Join buttons.
5. On the same address, `/robots.txt` ends with
   `Sitemap: https://primary.example.org/sitemap.xml`, letter for letter. That's both values as the
   build read them. Any other address would send the primary domain's own visitors away. Only
   `Disallow: /` means the build had no `SITE_URL`, or `ALLOW_SEARCH_ENGINES` wasn't `true`. Correct
   the value, deploy and check again before going on.
6. On the same address, `/sitemap.xml` lists the public pages, and nothing that is a sample, from
   the board demo, members-only or a draft. It's what search engines will read, so fix the content
   before DNS moves.

From this deploy until DNS moves, the test site's address sends its visitors to the primary domain,
where the old site still is: check the site on its Netlify address only. If the launch is put off
now, set `SITE_URL` back to the test site's address, remove `ALLOW_SEARCH_ENGINES`, and deploy.

### 11.4 The three domains in Netlify

Do this right before step 11.5. From step 11.3's deploy until DNS moves, the daily job (if
`CRON_SECRET` is set) ends up at the old site and does nothing. Step 11.7 runs it by hand.

Domain management → **Production domains**. All six names go on this one site:

1. **Add a domain** → **Add a domain you already own**: `primary.example.org`. Netlify adds
   `www.primary.example.org` with it. If the test site's domain is still marked the **primary
   domain**, select **Options** next to `primary.example.org` → **Set as primary domain**. Netlify
   then sends `www.primary.example.org` to it, and calls the daily job there.
2. **Add domain alias**, for `alias-one.example.org`, `www.alias-one.example.org`,
   `alias-two.example.com` and `www.alias-two.example.com` (skip a `www` name that Netlify has
   added already).

Netlify may advise `www` as the primary, because DNS is outside Netlify: a bare name can't use the
nearest-server routing of its CDN. Decision 0032 chose the bare name, and that works too.

**The 301s.** Netlify redirects only the primary's own `www` name. On an alias it shows the site as
it is, so the site does the rest: on the production deploy, any domain but `SITE_URL`'s gets a 301
to the same page there (`lib/site/primary-domain.ts`). The real domains stay out of the repository
that way, and an old address keeps its path, so the redirects map works from any domain. It needs
`SITE_URL` to be exactly the primary domain when the deploy is built (section 4.1).

Every address the services are given (steps 11.6 and 8.4) is the primary domain exactly: a webhook
sent to an address that redirects may not arrive.

### 11.5 The switch in GoDaddy

The same two records in each of the three domains, the primary first. Leave every other record
alone: the Resend records, and any MX or TXT record.

| Type | Name | Value | TTL |
| --- | --- | --- | --- |
| A | `@` | `75.2.60.5` (Netlify's load balancer) | 600 seconds |
| CNAME | `www` | the site's own Netlify address, `<site>.netlify.app` | 600 seconds |

- **If GoDaddy won't let you edit `@`,** the domain forwards somewhere or is connected to another
  site, and GoDaddy locks its records
  ([forwarding](https://www.godaddy.com/help/remove-my-domain-forwarding-19979),
  [connections](https://www.godaddy.com/help/remove-a-connection-from-my-domain-32079)). Delete the
  forwarding (**DNS** → **Forwarding**) or remove the connection first.
- Delete any other A or AAAA record for `@` (the old site's, or a parking page's; they're in the
  rollback copy). If GoDaddy offers an ALIAS or ANAME type for `@`, Netlify prefers it, pointing at
  `apex-loadbalancer.netlify.com`.

**Then the certificate.** DNS can take hours to spread, up to a day. Until then some visitors still
see the old site. Domain management shows each name verified as its records arrive, and **HTTPS**
shows one Let's Encrypt certificate for the whole site. It covers only the names whose DNS already
pointed at Netlify when it was issued: at first, just the test site's. So check that it lists all
six. If one is missing after its DNS has spread, select **Renew certificate**. Until a name is on
it, browsers warn visitors who open that name over HTTPS.

### 11.6 Point the services at the primary domain

At the switch, move everything that step 9.1 pointed at the test site. Only ever to the primary
domain: no `www` name and neither of the other two (decision 0032).

- [ ] **Supabase:** Authentication → URL Configuration → the Site URL is
      `https://primary.example.org`, and so is the only Redirect URL.
- [ ] **Sanity:** API → CORS origins: add `https://primary.example.org`, with **Allow credentials**,
      and remove the test site's.
- [ ] **Zeffy's webhook** (8.4): its endpoint is `https://primary.example.org/api/zeffy/webhook`.
      Change the address of the one that's there: if you delete it, Zeffy drops the deliveries it
      still has to retry. Note the signing secret's last characters first. If they change, follow
      step 8.4.3.
- [ ] **Zeffy's thank-you page** (8.2): `https://primary.example.org/join/thanks`.
- [ ] **Netlify:** nothing to do. `SITE_URL` and `ALLOW_SEARCH_ENGINES` changed in step 11.3, before
      DNS moved, and the primary domain in step 11.4.
- [ ] **Resend:** nothing to do. Its one domain is `mail.primary.example.org` (step 7.1).

Once the certificate covers the primary domain, check the webhook's address as in step 9.2, with
`site=https://primary.example.org`: 400 again. Deliveries that fail while the addresses change are
sent again, for up to 3 days.

If this launch's merge carried the board's changes, do steps 8 and 9 of section 9.3 now.

### 11.7 Daily jobs

If `CRON_SECRET` is set (section 1): Netlify → Functions → `daily-jobs` → **Run now**. Its log shows
the summary, counts only, with the Zeffy step complete. Running it again the same day sends
nothing twice. It then runs every day at 13:00 UTC. The test site runs it too, so all of this can be
tried before launch day.

If step 8.7.5 left the test member's Auto-renew on (Zeffy sent no update), check the nightly path,
which reads again the auto-renewals ending within 35 days. In the SQL Editor, for the test member
only:

```sql
update public.profiles set expires_at = now() + interval '20 days' where email = '<test address>';
```

Then press **Run now** again. The summary's `zeffy.renewals` should show `checked` 1 and `stopped`
1, and My Account should show **Auto-renew: Off**. The test member may get a renewal email too.
Tell the factory what you saw.

### 11.8 After the smoke tests: take the test site down

Once section 12 passes on the primary domain, and not before: if the launch is put off, the test
site comes back at its own domain (11.3).

- [ ] **The last test member:** the SQL in step 9.5, with every address it has had. Section 12
      changed the one it signs in with. If MailerLite's key is set, delete it there too.
- [ ] **No service still names the test site.** Step 11.6 moved them, so look once more: Supabase's
      Site URL and Redirect URLs, Sanity's CORS origins, Zeffy's webhook and thank-you page.
- [ ] **The temporary domain,** once the certificate lists all six of the Society's names (11.5).
      Delete its CNAME where your domain's DNS is, then straight away take `test.example.com` out of
      Netlify (Domain management → **Options** next to it). In that order, no record is left
      pointing at Netlify for a name it no longer serves, which Netlify calls a security risk.
      **HTTPS** should still list the six.

## 12. Smoke tests

On the test site first, with its address in place of the primary domain's (step 9.4), then on
`https://primary.example.org` once the certificate is there. Use your own test accounts, never a
member's: step 9.5 keeps the Individual test member for this. Step 11.8 comes after.

**The site**

- [ ] `curl -sI https://primary.example.org/sign-in`: 200, with `strict-transport-security:
      max-age=31536000` exactly, `x-content-type-options: nosniff`,
      `referrer-policy: strict-origin-when-cross-origin`,
      `content-security-policy: frame-ancestors 'self'`, `x-frame-options: SAMEORIGIN`, and no
      `x-powered-by`. On a `netlify.app` address the HSTS line is Netlify's own, with
      `includeSubDomains; preload`: if that shows on the Society's domain, report it.
- [ ] `curl -sI https://primary.example.org/server/app/index.html`: 404.
- [ ] Signed out, `curl -sI https://primary.example.org/account`: 307, to
      `/sign-in?next=%2Faccount`.
- [ ] `http://primary.example.org` goes to `https://primary.example.org/`.
- [ ] The other five names each answer `301 https://primary.example.org/events?month=2027-01`:

  ```bash
  for name in www.primary.example.org {,www.}alias-one.example.org {,www.}alias-two.example.com
  do
    curl -s -o /dev/null -w "$name: %{http_code} %{redirect_url}\n" \
      "https://$name/events?month=2027-01"
  done
  ```

  A 200 means that domain shows its own copy of the site: check that `SITE_URL` is the primary
  domain, then deploy again. A 000 means its DNS or certificate isn't ready (step 11.5).
- [ ] Each page opens, at phone width and on a computer: home, events (month and list), an event,
      the Artist Directory, sponsors, Join, Donate, About & Volunteer, Contact, privacy, terms, and
      an address that doesn't exist (the not-found page).
- [ ] The blog is hidden (decision 0041): `/blog` shows the not-found page, and neither the menus nor
      the home page link to it. If it opens, `SHOW_BLOG` is set: remove it and deploy.
- [ ] The home page's **Get our newsletter** box, above the sponsors: sign up with an address of yours
      that MailerLite has never had, confirm it from the email, then delete it in MailerLite. If no
      email comes, see step 6 of section 15.1. Without `MAILERLITE_API_KEY` there's no box: skip this.
- [ ] The calendar feed, `/events/feed.ics`, opens in a calendar app.
- [ ] `/robots.txt` names `https://primary.example.org/sitemap.xml` and keeps search engines out of
      only the private paths. If it says `Disallow: /`, search engines are still turned away: go
      back to step 11.3 (backlog P-7). On the test site, `Disallow: /` is what it should say.
- [ ] `/sitemap.xml` lists the site's pages at `https://primary.example.org/`, and no members-only
      or draft page (backlog P-7). On the test site it's empty.
- [ ] Each address in the redirects map (`lib/site/redirects.ts`) leads to its new page, from the
      primary domain and from each of the other two (decision 0032). One that leads to the blog, such
      as `/news`, goes to the home page while the blog is hidden.

**Sign-in and accounts**

- [ ] A sign-in link (step 7.2's check) and a password: set one at `/account/password`, sign out,
      sign in with it. A common password such as `password1234` is refused with "That password is
      too easy to guess" (leaked password protection, step 5.2).
- [ ] Step 5.3's two checks.
- [ ] Changing the sign-in address, as the test member (8.7), to another address of yours: start
      from a fresh sign-in (within 10 minutes), ask at `/account/email`, and both emails arrive.
      The first link says it's one of two, the second changes the address, and the old address
      gets the "has changed" notice. In Zeffy the member's contact now has the new address, with
      its payments, and the function log has no "Moving the Zeffy contact … failed" line.
- [ ] Visitors' addresses reach Supabase: sign in with a password from a phone, then Supabase →
      Logs (Auth): the `POST /token` line's `remote_addr` is the phone's own address, not a
      Netlify one. Netlify's edge function log has no "SUPABASE_SECRET_KEY isn't set" line. Stay
      signed in on the phone for over an hour, then open a page: the new `POST /token` line (the
      session refresh) shows the phone's address too. If either shows a Netlify address, raise
      **Authentication → Rate Limits** for launch day and tell the factory.

**Members-only**

- [ ] Signed out: a members-only event hides its location, a members-only post is locked, the
      venue directory shows the members-only message with no search box and no venues, and a
      members-only file doesn't download. On the primary domain the samples and the board-demo
      content are gone (step 9.5), so use the Society's own event and post, if it has any.
- [ ] Signed in as the Individual test member: the venue directory lists the venues, with phone
      numbers and contact names.
- [ ] Step 6.4's check exits 0.

**Payments, email and the Studio**

- [ ] The live check (8.7), on the test site.
- [ ] One volunteer sign-up from the live page reaches the coordinator's inbox, with the volunteer
      as Reply-To.
- [ ] If the classifieds ship: a listing from a test member reaches the moderation queue, and a
      message through its contact form reaches the poster. Signed out, the **Member Connect** filter
      shows the members-only message and no listings
      ([decision 0041](../decisions/0041-board-prelaunch-feedback.md)).
- [ ] Studio sign-in (6.3), live updates and draft mode (6.6). The ticket sale picker on an event
      lists the Society's ticket sales and not the membership form.
- [ ] In the Studio, on a computer and on a phone, open an event: the "Powered by Netlify" badge in
      the corner is below **Publish**, not on it. If it's on it, tell the factory: Netlify may have
      changed the badge ([decision 0038](../decisions/0038-netlify-badge-stays.md)).
- [ ] `/admin/members` and its CSV export, `/admin/payments` with the level mapping, `/admin/roles`,
      `/admin/artists`.

**Speed**

- [ ] Once the Society's content is in, PageSpeed Insights (Mobile) on the home page and the events
      calendar: 90 or more each (backlog Q-2). Record both scores. Under 90:
      [`performance.md`](../performance.md), "What the lab numbers leave out".
- [ ] After the first content change, the changed page's source (`view-source:`) still has its two
      font preloads in `<head>`.

## 13. The first days

- [ ] Each morning, the payment review list (`/admin/payments`), Zeffy's webhook log for failed
      deliveries, and the events the site couldn't process, which that log doesn't show: step 8.8's
      first query should list nothing new.
- [ ] Netlify's function logs: the daily job's summary (an error every night needs a look) and any
      email warnings. Netlify keeps function logs for at least a day, not much longer.
- [ ] Resend's dashboard: bounces, and the day's count against the plan.
- [ ] Supabase's Auth logs, for refused sign-ins after an announcement.
- [ ] The first time a member who changed their sign-in address renews automatically, note whether
      Zeffy's payment carries the old address or the new one, and tell the factory. A payment under
      the old address waits on the review list, where **Apply to this member** credits it.
- [x] The Sanity non-profit application (section 3): approved, and the plan is active as of
      2026-12-27.
- [ ] Tell the factory which FILL IN values in this runbook and in the DNS guides can be filled in.
      Values that aren't secret, such as record values, can go in the repository. The real domains,
      and addresses at them, never do (decision 0032).
- [ ] Keep the old site's hosting until Launch 2 is settled: it's the rollback (a Society
      decision).

Launch support lasts 30 days after launch (scope).

## 14. Rollback

From the smallest step to the largest:

**A bad deploy.** Netlify → Deploys → the last good production deploy → **Publish deploy**. That
republishes the earlier build without a rebuild. Then **Lock to stop auto publishing**, or the next
merge to `main` replaces it. Fix on `develop` and merge again, then unlock and publish the new
deploy. Database migrations don't
roll back with the code: if the bad deploy came with a migration, ask the factory whether the
earlier code works with it. For the board's changes (9.3) it doesn't: a classifieds listing wouldn't
open, and Artist members would see "Not a member yet". So fix those and deploy again.

**Never go back to a deploy from before step 11.3.** It was built with the test site's address, so
it would send the primary domain's visitors there, with a 301 their browsers remember, and turn
search engines away. If the launch deploy itself is the bad one, fix it and deploy again, or move
the domains back.

**The domains must go back to the old site.** Restore each domain's records, and its forwarding,
from the rollback copy (11.1). With the 600-second TTL, most visitors are back on the old site
within minutes. Meanwhile:

- Returning visitors may be refused the old site over plain HTTP (11.2).
- Browsers remember a 301. Someone who came by one of the other domains still goes to the primary,
  so the old site has to answer there too.
- Members can't sign in: Supabase's links point at the primary domain.
- The test site's address, until step 11.8 takes it down, still sends its visitors to the primary
  domain, and the site's Netlify address still lets search engines in. If the old site stays, change
  both settings back as at the end of step 11.3.
- Zeffy keeps taking payments. Deliveries to the domain fail and Zeffy retries them for 3 days.
  Once the site is back, the nightly reconciliation, if it's on, reads up to 30 days back, so the
  payments are applied then.

**The data.** Supabase → Database → **Backups** restores a daily backup (Pro keeps 7 days). The
project is down during the restore, and everything written since the backup is lost. Zeffy
payments since then come back through the webhook's retries and the reconciliation; anything else
(roles, check and cash payments, profile changes) has to be redone by hand. Deleting or restoring
data is a human gate (Destructive actions). Before a big write, such as the ClubExpress import,
note the time.

## 15. Launch 2

Each of these is switched on separately, whenever it's ready.

### 15.1 MailerLite: the newsletter box, email switches, member groups, the digest

The home page's newsletter box is part of Launch 1 (decision
[0041](../decisions/0041-board-prelaunch-feedback.md)). Do steps 1 to 4 when MailerLite is ready, then
set the key before a deploy you're making anyway, such as the test site's (9.1) or launch day's (11.3).
Nothing waits for it: without the key there's no box, and it can go in any day after launch with a
deploy of its own. To take the box away again, remove the key and deploy.

The same key turns on the two email switches on My Account and the sync that puts every member in
MailerLite. The digest needs no key, and is hidden with the blog.

The README has the steps, "Newsletter signup and email switches" (Before setting the key in
production) and "MailerLite member groups". The overview, and the fastest way to send the first
issue (it needs no key), are in [`newsletter-plan.md`](newsletter-plan.md). In short:

1. The Society's MailerLite account, on the Free plan (decision
   [0031](../decisions/0031-newsletter-plan.md)), and its DNS records on the primary domain
   ([`mailerlite-and-dmarc-dns-records.md`](mailerlite-and-dmarc-dns-records.md)). MailerLite shows
   the domain as **Authenticated**: until then it can't send as the Society.
2. **Double opt-in for API and integrations** on, and its confirmation email edited: visitors who use
   the box get that email. The old mailing list imported into the Newsletter group, with the people
   who unsubscribed from it (scope, "Data migration"; how:
   [`newsletter-plan.md`](newsletter-plan.md#whats-left), step 3). The box can go live before that.
   The ClubExpress import (15.4) can't: the sync puts members on the newsletter, and leaves alone only
   those MailerLite has as unsubscribed.
3. Count the members the sync will add, plus the old mailing list, against the plan's subscriber
   limit (the free plan's was 250 when checked on 2026-11-26). Past it, Free also pauses adding
   subscribers through the API, so the member sync and the signup box stop as well as sending.
   Everyone who uses the box adds to the count, so leave room and check it now and then.
   If the two come to more than 250, Parker revisits the plan before the key is set (decision
   0031). Lapsed members count too, since the sync adds them:
   `select count(*) from public.profiles where level is not null and status is not null;`
4. The README's check with one `curl` and an address of your own, other than your administrator
   account's (step 6 needs that one new to MailerLite): it must come back `active`, and no
   confirmation email may arrive (decision 0019). If it says `unconfirmed`, or an email arrives,
   don't set the key. Afterwards, delete that subscriber in MailerLite.

   Optional, with a test subscriber and a group they aren't in (`TOKEN` as in the README's step
   3): the member sync's tidy-up relies on MailerLite answering this with 204 or 404. Any other
   answer: tell the factory before setting the key.

   ```bash
   curl -s -o /dev/null -w '%{http_code}\n' -X DELETE -H "Authorization: Bearer $TOKEN" \
     https://connect.mailerlite.com/api/subscribers/<subscriber id>/groups/<group id>
   ```

5. Set `MAILERLITE_API_KEY` in Netlify, for **Production** only and marked secret (4.1), and deploy.
   Then press **Run now** on the daily job a few times (each member takes two requests), so every
   member is in MailerLite before they see the switches on My Account. The sync runs inside the daily
   job, so it needs `CRON_SECRET`. The box doesn't.
6. Check it. `/api/health` says `"mailerlite":true`, and the home page has the **Get our newsletter**
   box above the sponsors. Then the README's step 4, with the address of your administrator account
   (5.4), which has no membership, so the sync hasn't added it: sign up in the box, and confirm from
   the email MailerLite sends. Signed in to that account, My Account shows **Monthly newsletter** on.
   If it shows off, unset the key, deploy, and tell the factory.

   No email? The box says "Thanks for signing up!" to everyone, so look in spam, then in Netlify's
   function log, which says why a signup went no further: the address's second that day, the sixth
   from one internet connection, or one sent within 3 seconds of opening the page. MailerLite itself
   sends nothing to an active subscriber or to an address deleted there, so use a new address for
   each try.
7. Give the newsletter's writer its sender address: a no-reply address on the primary domain, with
   replies going to the Society's email (decision 0031). It names the real domain, so don't add it
   to the volunteer guide, which is in this repository.

### 15.2 Renewal reminders and lapsed notes

If `CRON_SECRET` waited for Launch 2:

- Step 8.6 matches Zeffy's reminders to the switch.
- If ClubExpress members are imported and ClubExpress sends its own renewal reminders, turn those
  off when the site's go on, or members get both.
- The first run sends the 30-day reminder to everyone due within 30 days at once, about a tenth of
  the members, plus the 7-day ones and the lapsed notes still due. Past Resend's daily quota, the
  rest go the next day
  ([decision 0006](../decisions/0006-daily-jobs-netlify-scheduled-function.md)).
- After the first run, read its summary in Netlify's function log and spot-check Resend's
  dashboard.

### 15.3 Member gig submissions and venue directors' events

Set `SANITY_API_WRITE_TOKEN` to a token with the Editor role (the Growth and non-profit plans have
it) and deploy. My Account's **My gigs** card then offers **Submit a gig** to every active member
([decision 0003](../decisions/0003-member-gig-submission.md)). Editors read "Gigs members send" in
[`events-and-venues.md`](../volunteer-guide/events-and-venues.md) first.

The same token turns on **Add an event** for venue directors
([decision 0030](../decisions/0030-venue-director-events.md)). Before it, give the venues their web
addresses (15.5): a venue without one takes events, but has no page to show them on. An
administrator then links each director on the **Roles** screen ("Venue directors" in
[`roles.md`](../volunteer-guide/roles.md#venue-directors)). Who they are is the Society's to say.

The token also lets the daily job take deleted members' names off the gigs they sent (decision
0034). Until it's set, the job keeps a note of each account it deletes, and catches up on the next
runs once it is.

### 15.4 The ClubExpress import

In Launch 1 if the export arrived by Dec 4, otherwise here. Importing the real export is a human
step (backlog G-2): only with Parker's approval, from Parker's own machine, never the factory
server. Use the importer from backlog G-1, `pnpm import:clubexpress` (README, "ClubExpress
import", and [`clubexpress-import.md`](../clubexpress-import.md)): a dry run first (the report,
nothing written), then the import with `--write`, against the production project named with
`--allow-host`. It reads the project's `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SECRET_KEY` from
the shell: enter the key with `read -rs`, as in step 6.4. Note the time first (section 14). If the
site's reminders are already on (`CRON_SECRET` is set), turn ClubExpress's renewal reminders off
at the import, and expect the next daily run to send the imported members' first reminders at
once (15.2). Otherwise turn them off when the site's go on. If `MAILERLITE_API_KEY` is set, that run
also starts adding every imported member to MailerLite, lapsed ones too: before the import, count them
against the plan's limit, and put the old mailing list and its unsubscribes in MailerLite (15.1, steps
2 and 3). Before launch day, import only while `CRON_SECRET` is unset: the daily job would email real
members links to the test site. What members are told about the move is Parker's call.

The import leaves out anyone whose membership ended more than 5 years ago
([decision 0033](../decisions/0033-five-year-record-limit.md)). The former members it does bring in
reach that limit one by one, and the daily job deletes each one's account and payments the day
after, unless they've renewed. So `CRON_SECRET` has to be set by the date the report gives for the
first of them.

### 15.5 The rest

- [ ] The classifieds, if they were hidden at Launch 1 (section 1).
- [ ] The sponsor campaign (decision 0026): its tiers in the level mapping (8.3), the Join page's
      Sponsor link (6.5), and the tiers in the Studio. Its campaign and rate IDs also go into
      `SPONSOR_CAMPAIGN` in `lib/zeffy/level-mapping.ts` (then `pnpm fixtures:generate`): a code
      change for the factory. With two or more tiers, a sponsor's check or cash payment can't be
      added to Zeffy until follow-up op-podqi is built: it still counts, but waits under **Not in
      Zeffy yet** on the member list ("more than one Zeffy rate").
- [ ] DMARC tightened once both senders pass (the MailerLite guide's step 7).
- [ ] Venue pages (backlog V-3): venues made before them have no web address, so they have no
      page yet. First look through **Venues** in the Studio for a private address, such as a
      member's home used for a members' event: a venue with a web address is public and in the
      sitemap, so take such a venue off its events (leave their venue empty) and delete it. Then
      open each of the others, press **Generate** next to **Web address**, and publish it
      ("Venues" in [`events-and-venues.md`](../volunteer-guide/events-and-venues.md#venues)).
