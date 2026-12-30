# The member list

The **Members** screen lists everyone with an account on the website, with their membership, and
records payments made by check or in cash. It's for administrators and membership managers. Open
it from the admin menu (it's the first entry), or
by adding `/admin/members` to the website's address, for example
`https://<the Society's website>/admin/members`, and sign in if the website asks. Anyone else who
opens it is told that only administrators and membership managers can see the member list. An
administrator gives the Membership Manager role on the [Roles](roles.md) screen.

## Totals

The **Totals** table counts the members of each level, Individual, Artist and Sponsor, by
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

![The Members screen: the Totals table of members by level and status, the Find members form with Search, Status and Level, and the start of the list, with each member's name, email address, level, status, end date and the year they joined](images/members-list.png)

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

A name or phone number that starts with `=`, `+`, `-` or `@`, such as +1 479 555 0100, gets an
apostrophe in front of it in the file, so a spreadsheet shows it as text rather than running it as
a formula.

The file holds members' personal details: keep it somewhere only you can open, and delete it when
you no longer need it.

## A member's page

Select a member's name in the list to open their page. It shows their email address, phone, level,
status, the day the membership ends (and whether it renews by itself) and the year they joined.
Below that are their payments, newest first: the day each was paid, how (Zeffy, check, cash, or
imported from the old system), the amount, the level, the day that payment made the membership run
until, whether Zeffy has it, and who recorded a check or cash payment. A payment imported from the
old system shows the membership ClubExpress had: $0.00, because it was paid there, dated the day
that membership year started. **Back to the member list** at the top goes back to the list.

An address that isn't a member's page, such as a mistyped one or the page of an account that has
been deleted, says **Page not found**, with the admin menu still there and a link back to the list.

![A member's page: their email address, phone, level, status, end date and the year they joined, the form to record a check or cash payment, and their payments below](images/member-page.png)

### A member's email address

Members change the address they sign in with themselves: **Change your sign-in email address** in
My Account. If they last signed in more than 10 minutes ago, the website asks them to sign in again
first. It emails a confirmation link to their current address and another to the new one, and the
address changes once both links are used, within an hour. Then the old address gets an email saying
the address has changed. Their Zeffy contact and MailerLite follow by themselves.

A member who can no longer get email at their old address can't use the first link. A technical
volunteer can change the address for them in Supabase (see "Changing the sign-in address" in the
README); then change it on the member's Zeffy contact too
([Member contacts in Zeffy](zeffy-contacts.md)).

## Recording a check or cash payment

When a member pays by check or in cash:

1. Find them in the list and open their page.
2. Under **Record a check or cash payment**, choose **Check** or **Cash**.
3. Check **Level it pays for**. It starts at the member's level, and each level shows its yearly
   dues, which is the amount recorded.
4. Check **Day it was paid**. It starts at today, and it can't be in the future or more than a year
   ago.
5. Select **Record payment**.

The website records the payment and extends the membership at once: by a year from the day it
ends, or, if it has ended already, by a year from the day they paid. The message under the button
says until when. Then the website adds the payment to Zeffy, the Society's record of every payment,
and Zeffy emails the member its confirmation. The website sends no email of its own. The payment
comes first in the member's payments:

![The member's payments after recording a check: the check for Artist, recorded by Jordan Ellis, marked Not in Zeffy yet because the website isn't connected to Zeffy yet, above last year's payment made on Zeffy](images/member-payments.png)

Good to know:

- The amount is always the level's yearly dues. If someone gave more, such as a donation on top,
  record the extra in Zeffy.
- Before recording a payment again because you aren't sure it went through, look at the member's
  payments: if it's listed, it's recorded.
- Recording a payment doesn't change whether the membership renews by itself: a member on yearly
  auto-renew keeps renewing on Zeffy.
- To fix a payment recorded by mistake, ask the website's technical contact. There's no screen for
  changing or removing one.

## Payments not in Zeffy yet

Sometimes the website can't add a payment to Zeffy straight away. The payment still counts: the
membership is extended either way. The payment shows **Not in Zeffy yet** on the member's page,
and at the top of the member list under **Not in Zeffy yet**, with the reason. The website tries
again every night, and Zeffy sends the member its confirmation once it has the payment.

![The Not in Zeffy yet list at the top of the member list: one check payment, with the member, how and when it was paid, the level, and why Zeffy doesn't have it yet](images/members-not-in-zeffy.png)

The reasons:

- **The website isn't connected to Zeffy yet**: the connection is set up at launch.
- **Zeffy takes payments from the website only once the Society finishes Zeffy's verification**:
  an administrator of the Society's Zeffy account needs to finish it.
- **The level mapping has no Zeffy rate for the level**, or **more than one**: an administrator
  fixes the [level mapping](payment-review.md#the-level-mapping).
- **Zeffy has no membership form with the id in the level mapping**: the mapping needs the
  membership form's current id.
- **Zeffy was busy**, or **couldn't be reached**: nothing to do; it goes through on a later night.
- **Zeffy didn't confirm it**: the website sent it, but no answer came back, so Zeffy may have it.
  The website looks for it in Zeffy before it sends it again, so it isn't recorded twice.
- **Zeffy refused it**, with Zeffy's reason: tell the website's technical contact.
- **A payment recorded in Zeffy by hand for this member is on the Payment review list**, and it may
  be this one: process it again there first ([A check or cash payment recorded in Zeffy by
  hand](payment-review.md#a-check-or-cash-payment-recorded-in-zeffy-by-hand)). Until then the
  website doesn't add this one to Zeffy, so Zeffy doesn't get it twice.
- **The member's account is gone**: the account was deleted after the payment was recorded. The
  payment stays in the records until 5 years after it was made (see
  [When a former member's records are deleted](#when-a-former-members-records-are-deleted)), and
  Zeffy doesn't get it.

A payment that Zeffy has, but that the website has two records of, shows **Two records** on the
member's page. It's listed at the top of the member list under **Two records**, not counted with
the payments not in Zeffy yet. Tell the website's technical contact.

You can also record the payment in Zeffy yourself (a payment recorded by hand on the membership
form at the member's level, or for a sponsor on the sponsor form at their tier, with their email
address): the website notices it and marks its own record as in Zeffy, without extending the
membership a second time. If the payment goes to the
[Payment review](payment-review.md#a-check-or-cash-payment-recorded-in-zeffy-by-hand) list instead
(recorded at a rate the level mapping doesn't have, say), processing it again there does the same.
Until then, the website doesn't add its own record to Zeffy.

## When a former member's records are deleted

The website deletes a former member's account and payments 5 years after their membership ended, as
the privacy policy says. It does this by itself, the next morning: the records of a membership that
ended on May 31, 2022 are kept through May 31, 2027 and go on June 1. Their page, their payments and
any classifieds or artist listings go, and they're no longer in the list or the spreadsheet. It can't
be undone. Someone who rejoins keeps everything, and the 5 years count from when that membership ends.

Gigs they sent from My Account stay on the calendar, but their name comes off: the website clears
**Submitted by** on each one ([Gigs members send](events-and-venues.md#gigs-members-send)).

The website keeps the records of:

- **Someone with a staff role**, for as long as they have it on the [Roles](roles.md) screen.
- **Someone with a payment on the [Payment review](payment-review.md) screen**, until it's dealt
  with. So don't leave flags open: one that nobody closes keeps the person's records longer than
  the privacy policy says.
- **An account that never had a membership** (**Never paid**): there's no end date to count from.

A payment that belongs to no member goes 5 years after it was made: one closed on the
[Payment review](payment-review.md) screen as **No single member to match** without being applied,
or one whose member's account was deleted by hand. One still waiting on the Payment review screen
stays until its flag is closed.

What Zeffy has about them stays in Zeffy. In MailerLite they leave the website's groups, and stay
on the newsletter list if they were on it, until they unsubscribe.

## Someone without an account

A payment can be recorded here only for someone who has an account. For someone new, record the
payment in Zeffy (by hand, on the membership form, or the sponsor form for a sponsor, with their
email address). The website then makes their account, records the membership and sends them the
welcome email, as it does for a payment made online.
