# The ClubExpress import

Backlog G-1. The command moves the Society's members from ClubExpress to the website, keeping each
membership's expiration date. It is built for the Society's real export, whose columns are below, and
tested on made-up members only (decision 0027). The export itself stays on Parker's computer
(decision 0036): importing it is a human step, which he approves and runs in an approved environment
(backlog G-2). Nobody runs it on the factory server.

## What it does

It reads the member export from ClubExpress (a CSV file) through a mapping config, then for each
member in it:

- finds the website account with that email address, or makes one, confirmed, so the member can
  sign in with an email link from the sign-in page straight away;
- gives the account the member's level and expiration date, and records that membership as one
  payment, shown as **Imported** on the member's page in the admin.

Rows with the same email address become one member, with the latest expiration date
([below](#rows-with-the-same-email-address)). It leaves out anyone whose membership ended more than 5
years ago: the Society keeps its records for at most 5 years after a membership ends (decision 0033).

It emails nobody. Running it again changes nothing for a member already imported.

## Before you start

- The export holds members' personal details. Keep it outside the repository folder (the repository
  is public), on the computer you run the import from, and delete it when you're done.
- Set `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SECRET_KEY` for the project to import into, in the
  shell or in `.env.local` on that computer. The command refuses any project but a local stack
  unless `--allow-host` names the project's host, for example
  `--allow-host abcdefgh.supabase.co`.
- Give each member type its level, in a copy of the mapping ([below](#a-level-for-each-member-type)).
- If `MAILERLITE_API_KEY` is set on the site, first put the current newsletter list in MailerLite, with
  the people who unsubscribed from it: a human step ([launch runbook](launch/launch-runbook.md), section
  15.1, step 2). The daily job adds every imported member to the newsletter, and leaves alone only those
  MailerLite has as unsubscribed, bounced or junk.
- The file must be UTF-8 text. In Excel, save it as **CSV UTF-8**. The command stops at any other
  encoding, which would garble accented letters in members' names.

## The Society's export

| Column | In the mapping | What the website does with it |
| --- | --- | --- |
| `member_number` | `memberNumber` | Names the row in the report. It may have letters (`A1`). The website doesn't store it. |
| `first_name`, `last_name` | `firstName`, `lastName` | The member's name. |
| `primary_email` | `email` | The address they sign in with. |
| `cell_phone`, `phone` | `phone` | The first with a full number, cell phone first. |
| `member_type_name` | `memberType` | Gives the membership level, through the mapping's `levels`. |
| `level` | `household` | **Not the membership level:** `Primary` or `Secondary` member of a household. |
| `expiration_date` | `expiresOn` | The membership's last day. The time after it (`5/23/2020 12:00:00 AM`) is ignored. |
| `membership_status_description` | not used | The website works out the status from the expiration date. It has no grace period, so someone ClubExpress still calls active after that date is lapsed here. Before you import, check anyone it calls neither active nor expired (dropped, say): they come in by that date all the same. |
| `login_name`, `work_company`, `address1`, `address2`, `city`, `state`, `zip`, `country` | not used | Not imported. |

Two things aren't in it:

- **The join date.** Without one, a member joins on the day their current membership year started, so
  someone who has renewed for years sees this year or last as **Member since** on My Account. If
  ClubExpress can add the join date to the export, name its column in the mapping as `joinedOn`
  before you import: running the import again doesn't correct it.
- **Who ClubExpress renews by itself.** The report can't list them, so look them up in ClubExpress.
  Until that's stopped there, it can go on charging them without the website knowing.

If ClubExpress changes the columns, change their names in your copy of the mapping.

### A level for each member type

The mapping lists the export's ten member types, each with `null`: no level yet, and nobody of that
type is imported. **Parker confirms each one's level.** Copy the file (it holds no one's details),
replace each `null` with `"individual"`, `"artist"` or `"sponsor"`, and pass the copy
with `--mapping`:

```bash
cp scripts/import/clubexpress-mapping.json ~/clubexpress/mapping.json
```

- What each level opens up is in [`board-decisions.md`](spec/board-decisions.md) §1. Every level sees
  the venue directory's booking contacts and can submit gigs (decision 0041).
- The website has no family or student membership (§2). Whatever level you choose, members renew at
  that of the three they pick, at its price.
- Leave `null` for a type whose members shouldn't get an account and the website's emails.
- Do it before `--write`: the import never changes a member it has already imported.

**Parker's choices (decision 0037):** every member type maps to `individual`, and decision 0041
keeps it so. Musician Member gets an upgrade offer later. Family members are each individual, and
people who share an email merge as above. Pending and Dropped members are left out of the import
file. The join date comes from the Join Date report, joined to the export on Parker's laptop and
named `joinedOn` in his mapping. The member files stay on his laptop.

### Rows with the same email address

One address signs in one person, so these rows become one member. The row with the latest expiration
date counts. If they end the same day, as a household's do, it's the primary member's, or else the
first in the file. The name, phone, member type and date all come from that row, and nothing from the
others.

If that row can't be imported (its member type has no level yet, say), or one of the rows has no date
to compare, nobody with the address is imported until it's fixed. Otherwise an older membership would
take the newer one's place, and running the import again wouldn't correct it.

### Households

The website has no family memberships (board decisions §2), so each person has their own:

- A **secondary** member with their own email address gets an account like anyone else's, with their
  member type's level and their row's expiration date. After that, each renews their own.
- One who shares the primary member's address is merged into that row, and has no account until they
  have an address of their own.

The report lists both.

## Running it

1. **Check the file.** Without the two settings above, the command reads only the file:

   ```bash
   pnpm import:clubexpress ~/clubexpress/members.csv
   ```

   The **Columns** section should have no `STOPPED` line, and its **Not imported** list only columns
   you mean to leave out. With the mapping as it comes, nobody can be imported yet: the report counts
   the rows of each member type, for choosing the levels, and already lists the rows to fix and the
   ones it merges.

2. **Fill in the levels** in your copy of the mapping, and run it again with the copy, until the
   rows left under **Not imported** are ones you mean to leave out:

   ```bash
   pnpm import:clubexpress ~/clubexpress/members.csv --mapping ~/clubexpress/mapping.json
   ```

3. **Dry run against the project.** With the settings, it also reads the website's accounts and says
   what the import would do to each member. It writes nothing.

   ```bash
   pnpm import:clubexpress ~/clubexpress/members.csv --mapping ~/clubexpress/mapping.json \
     --allow-host abcdefgh.supabase.co
   ```

4. **Import.** The same command with `--write`. It prints the same report, ending with what it did.

   ```bash
   pnpm import:clubexpress ~/clubexpress/members.csv --mapping ~/clubexpress/mapping.json \
     --allow-host abcdefgh.supabase.co --write
   ```

A row that can't be imported doesn't stop the others. Fix it in the export (or the mapping) and run
the import again: the members imported before show as **already imported**, and the fixed rows are
imported. The command ends with exit code 1 if any member failed, or if the mapping doesn't match the
file.

## Reading the report

The report names rows by their number in the export, as a spreadsheet shows them (the header is row
1), and by ClubExpress member number. It never shows a member's name, address or phone, so it can be
kept or passed on. Even when the mapping names the wrong column, a date it can't read shows only how
it's written (`99-99-9999`), member types that aren't in the mapping are counted, not listed, unless
other rows' types are in it, and member numbers show only when most rows have one and every one looks
like a member number (digits, maybe after a few letters, such as `10001`): otherwise the report says
so and names rows by their number alone.

- **Columns:** the columns it reads, the ones nothing is imported from (address and so on), and
  mapped columns the file doesn't have. A missing email, member type or expiration date column
  stops everything: `STOPPED`.
- **Rows:** how many can be imported, by level and by status today (active, expiring within 30 days,
  or lapsed), how many are merged into another row, and how many are left out. If any are lapsed, it
  also gives the date the first of them reaches the 5-year limit: keep that date (see "After the
  import").
- **Not imported**, with the reason: no email address or an invalid one; no expiration date, or one
  not written in the mapping's date format; the same address as a row with no date to compare; a
  member type that isn't in the mapping. Each row's status comes after its number, so you can see
  which are current members: ask those for an email address first. Member types with no level yet
  are counted by type, not row by row.
- **Merged**: the rows whose address another row has too, the row each went into and why. If that row
  can't be imported, the line says so: nobody with the address is, even a current member. Where the
  names differ, it may be a second person, who gets no account.
- **Left out**: the rows whose membership ended more than 5 years ago, by number. There's nothing to
  fix in them, whatever else is wrong. If the list is longer than you expect, or a current member is
  on it, check their expiration date in the export, and that the mapping's `expiresOn` names the
  right column.
- **Imported with a change**: a phone number left out because no phone column held a full number
  with its area code (My Account's form would refuse it); no first name; a name cut to 100
  characters; a missing, unreadable or impossible join date (the member then joins on the day their
  membership year started); a membership ClubExpress renews by itself (see below); an expiration
  date more than two years away, worth checking; a secondary household member.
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
- **Join date** from the export, or the day the membership year started: the Society's export has
  none. Either way no welcome email goes out on their first payment.
- **Automatic renewal off**, whatever ClubExpress says. On the website it means Zeffy renews the
  membership, and no imported member has a Zeffy plan yet: they renew on the Join page, and their
  first payment on Zeffy can turn it on (decision 0021). Decide how the members ClubExpress renews by
  itself hear that this stops. The report lists them only if the export has a column for it.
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
- If `MAILERLITE_API_KEY` is set, the next daily job puts the imported members in their MailerLite
  groups (or press **Run now** on the daily job in Netlify).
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
| `columns.household` | Optional: `Primary` or `Secondary` household member. Blank counts as primary, any other word as secondary. |
| `columns.phone` | One column, or a list (home, cell, work): the first with a usable number wins. |
| `dateFormat` | `MM/DD/YYYY`, `DD/MM/YYYY` or `YYYY-MM-DD`. A time of day after the date is ignored. |
| `levels` | Each ClubExpress member type and its level: `individual`, `artist`, `sponsor`, or `null` for none yet. |
| `yes` | The values in the automatic renewal column that mean yes (default `Yes`, `Y`, `True`, `1`). |

Column names and member types match whatever their case and spacing. A key the config doesn't know
is an error, so a misspelled one can't leave a column out quietly.

## Tests

On made-up members only: `scripts/import/fixtures/clubexpress-sample.csv` and the unit tests next to
it (`pnpm test scripts/import`), `supabase/tests/clubexpress_import_test.sql` (`pnpm test:db`), and
`e2e/clubexpress-import.spec.ts`, which runs the command against the local stack (dry run, import,
import again), checks every member and that no email went out, then signs an imported member in
with an email link and finds their membership on My Account.
