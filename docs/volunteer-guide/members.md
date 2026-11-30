# The member list

The **Members** screen lists everyone with an account on the website, with their membership. It's
for administrators and membership managers. Open it from the admin menu (it's the first entry), or
by adding `/admin/members` to the website's address, for example
`https://<the Society's website>/admin/members`, and sign in if the website asks. Anyone else who
opens it is told that only administrators and membership managers can see the member list. An
administrator gives the Membership Manager role on the [Roles](roles.md) screen.

## Totals

The **Totals** table counts the members of each level, Individual, Band, Business and Sponsor, by
status, and then all levels together. It always counts everyone, whatever you search for below.
Accounts that never paid, such as a volunteer's, aren't in the table: the line under it says how
many there are.

## What each status means

- **Active**: the membership ends more than 30 days from now.
- **Expiring soon**: it ends within 30 days. Members on yearly auto-renew show this too, with
  "Renews by itself" under the date: Zeffy renews their membership, and the website records it.
- **Lapsed**: it has ended. There's no grace period: members-only access stops then.
- **Never paid**: an account with no membership yet.

When a member stops their auto-renew in Zeffy, "Renews by itself" goes away, and their My Account
says "Auto-renew: Off", once the website hears of it: as soon as Zeffy reports the change, or at
the latest at the morning check in the five weeks before their renewal date, before the first
renewal reminder goes out. Until then the website still shows auto-renew as on.

This screen works the status out from the end date each time it opens, so it's right to the
minute, even before the website's morning update (see
[Membership statuses and automatic emails](membership-emails.md)).

## Finding members

1. Under **Find members**, type part of a name, an email address or a phone number in **Search**.
   Capitals and accents don't matter ("jose" finds José). With more than one word, each must match:
   "ruth abbott".
2. To list only some members, choose a **Status**, a **Level**, or both.
3. Select **Show members**.

The list shows each member's name, email address, level, status, the day the membership ends and
the year they joined, by last name. **Show everyone** clears the search and the choices. On a
phone, the list scrolls sideways: swipe it to see the other columns.

The page's address keeps the search and the choices, so you can bookmark a list you use often, such
as everyone whose membership is expiring soon.

## Downloading the list

**Export CSV** downloads the members listed, with the search and the choices you made, as a
spreadsheet file (CSV) that Excel, Numbers and Google Sheets open. It has each member's first and
last name, email address, phone, level, status, end date, whether it renews by itself, and the day
they joined. The file is named with the day you downloaded it, for example
`obs-members-2026-11-30.csv`.

A name that starts with `=`, `+`, `-` or `@` gets an apostrophe in front of it in the file, so a
spreadsheet shows it as text rather than running it as a formula.

The file holds members' personal details: keep it somewhere only you can open, and delete it when
you no longer need it.

## Still to come

Recording a check or cash payment from this screen.
