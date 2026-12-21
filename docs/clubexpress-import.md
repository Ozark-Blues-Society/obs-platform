# The ClubExpress import

Backlog G-1. The command moves the Society's members from ClubExpress to the website, keeping each
membership's expiration date. It is built and tested on made-up members only (decision 0027).
Importing the real member export is a human step: Parker approves it and runs it in an approved
environment (backlog G-2). Nobody runs it on the factory server.

## What it does

It reads the member export from ClubExpress (a CSV file) through a mapping config, then for each
member in it:

- finds the website account with that email address, or makes one, confirmed, so the member can
  sign in with an email link from the sign-in page straight away;
- gives the account the member's level and expiration date, and records that membership as one
  payment, shown as **Imported** on the member's page in the admin.

It leaves out anyone whose membership ended more than 5 years ago: the Society keeps its records for
at most 5 years after a membership ends (decision 0033).

It emails nobody. Running it again changes nothing for a member already imported.

## Before you start

- The export holds members' personal details. Keep it outside the repository folder (the repository
  is public), on the computer you run the import from, and delete it when you're done.
- Set `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SECRET_KEY` for the project to import into, in the
  shell or in `.env.local` on that computer. The command refuses any project but a local stack
  unless `--allow-host` names the project's host, for example
  `--allow-host abcdefgh.supabase.co`.
- Check `scripts/import/clubexpress-mapping.json` against the export's header row. Its column names
  are a best guess until the real export arrives. If yours differ, copy the file, change the copy,
  and pass it with `--mapping <file>`.
- The file must be UTF-8 text. In Excel, save it as **CSV UTF-8**. The command stops at any other
  encoding, which would garble accented letters in members' names.

## Running it

1. **Check the file.** Without the two settings above, the command reads only the file:

   ```bash
   pnpm import:clubexpress ~/clubexpress/members.csv
   ```

   Fix the mapping until the report's **Columns** section has no `STOPPED` line and the **Not
   imported** list holds only columns you mean to leave out.

2. **Dry run against the project.** With the settings, it also reads the website's accounts and says
   what the import would do to each member. It writes nothing.

   ```bash
   pnpm import:clubexpress ~/clubexpress/members.csv --allow-host abcdefgh.supabase.co
   ```

3. **Import.** The same command with `--write`. It prints the same report, ending with what it did.

   ```bash
   pnpm import:clubexpress ~/clubexpress/members.csv --allow-host abcdefgh.supabase.co --write
   ```

A row that can't be imported doesn't stop the others. Fix it in the export (or the mapping) and run
the import again: the members imported before show as **already imported**, and the fixed rows are
imported. The command ends with exit code 1 if any member failed, or if the mapping doesn't match the
file.

## Reading the report

The report names rows by their number in the export, as a spreadsheet shows them (the header is row
1), and by ClubExpress member number. It never shows a member's name, address or phone, so it can be
kept or passed on. Even when the mapping names the wrong column, a date it can't read shows only how
it's written (`99-99-9999`), member types that look like members' details are counted, not listed,
and member numbers show only when every one looks like a member number (digits, maybe after a few
letters, such as `10001`): otherwise the report says so and names rows by their number alone.

- **Columns:** the columns it reads, the ones nothing is imported from (address, notes and so on),
  and mapped columns the file doesn't have. A missing email, member type or expiration date column
  stops everything: `STOPPED`.
- **Rows:** how many can be imported, by level and by status today (active, expiring within 30 days,
  or lapsed), and how many are left out. If any are lapsed, it also gives the date the first of them
  reaches the 5-year limit: keep that date (see "After the import").
- **Not imported**, with the reason: no email address or an invalid one; two rows with the same
  address (one address signs in one person, so a person decides whose it is); a member type that
  isn't in the mapping (the list of such types follows); no expiration date, or one not written in
  the mapping's date format.
- **Left out**: the rows whose membership ended more than 5 years ago, by number. There's nothing to
  fix in them, whatever else is wrong. If the list is longer than you expect, or a current member is
  on it, check their expiration date in the export, and that the mapping's `expiresOn` names the
  right column.
- **Imported with a change**: a phone number left out because no phone column held a full number
  with its area code (My Account's form would refuse it); no first name; a name cut to 100
  characters; a missing, unreadable or impossible join date (the member then joins on the day their
  membership year started); a membership ClubExpress renews by itself (see below); an expiration
  date more than two years away, worth checking.
- **On the website** (dry run) or **Written**: new accounts; memberships added to accounts members
  already had (someone who signed in before the import); already imported; and two cases left
  unchanged for a person to sort out: someone who is **already a member on the website** (paid on
  Zeffy, or by check or cash, before the import: compare the two memberships by hand) and an address
  **two accounts have**. Failures say why.

## What each member gets

- **An account**, confirmed: sign-ups are off (README, "Sign-in"), and an unconfirmed account
  couldn't sign in with a link. Supabase Auth sends nothing when the import makes it.
- **Level** from the member type, through the mapping's `levels`.
- **Expiration date**: the end of the export's expiration date, 11:59 PM Central Time, because
  ClubExpress counts that last day in. The status follows it by the daily job's rule.
- **Join date** from the export (or the day the membership year started), so renewals keep the join
  anniversary and no welcome email goes out on their first payment.
- **Automatic renewal off**, whatever ClubExpress says. On the website it means Zeffy renews the
  membership, and no imported member has a Zeffy plan yet: they renew on the Join page, and their
  first payment on Zeffy can turn it on (decision 0021). The report lists the members ClubExpress
  renews by itself: decide how they hear that this stops.
- **Name and phone** only where the account has none: what a member wrote on the website stays.
- **Staff notes are never imported.** Members can read their own profile's notes, so the mapping has
  no field for them.
- **One payment**, kind `import`: $0.00 (it was paid in ClubExpress), dated the day that membership
  year started (today at the latest), for the level, running until the expiration date. The
  database allows one per member (`record_import_payment` in
  `supabase/migrations/20261211030000_clubexpress_import.sql`).

## After the import

- Members sign in from the sign-in page with **Email me a sign-in link**. Telling them about the new
  site is Parker's decision; the import sends nothing.
- The next daily job puts the imported members in their MailerLite groups (or press **Run now** on
  the daily job in Netlify). The current newsletter list, with the people on it who aren't members,
  goes into MailerLite through MailerLite's own import: a human step.
- Renewal reminders go out 30 and 7 days before each membership ends, and the lapsed note 14 days
  after, as for every member. A membership that ended more than 20 days before the import gets no
  lapsed note.
- A lapsed member who never renews has their account and payments deleted 5 years after their
  membership ended (decision 0033). The daily job does it the day after (README, "Daily jobs"), so
  it has to be on by the date the report gives for the first of them: `CRON_SECRET` is set
  ([launch runbook](launch/launch-runbook.md), section 1).

## The mapping config

| Key | What it holds |
| --- | --- |
| `columns.email`, `columns.memberType`, `columns.expiresOn` | The columns every member needs. |
| `columns.memberNumber`, `firstName`, `lastName`, `joinedOn`, `autoRenew` | Optional columns. |
| `columns.phone` | One column, or a list (home, cell, work): the first with a usable number wins. |
| `dateFormat` | `MM/DD/YYYY`, `DD/MM/YYYY` or `YYYY-MM-DD`. A time of day after the date is ignored. |
| `levels` | Each ClubExpress member type and its level: `individual`, `band`, `business` or `sponsor`. |
| `yes` | The values in the automatic renewal column that mean yes (default `Yes`, `Y`, `True`, `1`). |

Column names and member types match whatever their case and spacing. A key the config doesn't know
is an error, so a misspelled one can't leave a column out quietly.

## Tests

On made-up members only: `scripts/import/fixtures/clubexpress-sample.csv` and the unit tests next to
it (`pnpm test scripts/import`), `supabase/tests/clubexpress_import_test.sql` (`pnpm test:db`), and
`e2e/clubexpress-import.spec.ts`, which runs the command against the local stack (dry run, import,
import again), checks every member and that no email went out, then signs an imported member in
with an email link and finds their membership on My Account.
