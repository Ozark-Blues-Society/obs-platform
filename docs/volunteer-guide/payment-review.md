# Reviewing membership payments

Members pay for their memberships in Zeffy. The website hears about each payment from Zeffy, and
checks again every night, then records the membership by itself: the member's level and the date
it ends. A new member gets an account and a welcome email with a sign-in link.

A few payments need a person instead. They wait on the **Payment review** screen, for
administrators and membership managers. Open it from the admin menu, or by adding
`/admin/payments` to the website's address, for example
`https://<the Society's website>/admin/payments`, and sign in if the website asks. Anyone else who
opens it is told that only administrators and membership managers can review payments. An
administrator gives the Membership Manager role on the [Roles](roles.md) screen.

## The list

**Waiting for review** lists the payments nobody has dealt with yet, oldest first. Each one shows
why it's there, when it was flagged, who paid and how much, the date it was paid, the buyer's email
address, the membership rate it bought, the member it's recorded for (if any), and Zeffy's id for
the payment. A sentence under the heading says what happened and whether it changed a membership.

![A payment waiting for review: Rate not in the level mapping, flagged today, Sam Ortega for $50.00. Its rate ("Band") isn't in the level mapping, so no membership changed. The card shows the payment's details, links to Zeffy, the level to add the rate at with an Add the rate and apply the payment button, and Mark resolved and Dismiss](images/payment-review.png)

To look at the payment in Zeffy, use **The receipt in Zeffy** link when there is one, or sign in to
Zeffy and find the payment under Payments by the buyer's name or email. Refunds are made in Zeffy,
not on the website.

## Why a payment is on the list

- **Rate not in the level mapping**: the payment bought a rate the website doesn't know, so it
  can't tell which membership level it is. No membership changed. **Member** shows the member who
  signs in with the buyer's email address or, when nobody does, the one who used to. See
  [Adding a new rate](#adding-a-new-rate).
- **No single member to match**: the website couldn't tell whose membership the payment is for. No
  membership changed. The sentence on the card says why:
  - the buyer paid with an email address the member on the card used to sign in with, before they
    changed it. Members can change the address they sign in with, but Zeffy may keep sending their
    yearly renewal under the address they typed when they first paid. The website doesn't make an
    account for the old address, because by now it may be someone else's (a family's shared
    address, say). See
    [A payment under a member's old address](#a-payment-under-a-members-old-address);
  - the buyer's email address doesn't match exactly one member account. Look at the address on the
    card. If it has an accent, quotes or a dot at the end, the website can't make an account with it
    (its sign-in system refuses such addresses), and **Process again** won't change that: ask the
    buyer for another address, then ask the website's technical contact to set up the membership.
    Otherwise more than one member account has the address: someone has two accounts. Once that's
    sorted out, select **Process again**. If you can't find a member with the address on the
    [Members](members.md) screen, more than one member used to sign in with it: ask the website's
    technical contact;
  - the payment has no buyer email, or it's for more than one membership (someone bought two in one
    go): the website can't record these by itself.
- **Refunded in full**: the payment was refunded in Zeffy.
- **Dispute lost**: the buyer disputed the payment with their bank, and the Society lost.
- **Deleted in Zeffy**: someone deleted the payment in Zeffy (only payments recorded by hand or
  imported can be deleted there).

The website never ends a membership by itself, even after a refund or a lost dispute: the card says
whether the payment changed a membership, and a person decides what happens next. The website
doesn't have a screen for changing a membership yet, so if one should end early, ask the website's
technical contact.

## Closing a flag

When you've dealt with a payment, close its flag. It leaves the list, and the website records who
closed it, when, and how:

- **Mark resolved**: you did something about it, for example refunded the buyer in Zeffy or sorted
  out the membership with the member.
- **Dismiss**: nothing needed doing, for example a refund of a payment made twice by mistake, where
  the member keeps their membership.

Close every flag in the end, old ones too: while a former member has a payment waiting here, the
website doesn't delete their records after 5 years, as it otherwise does
([When a former member's records are deleted](members.md#when-a-former-members-records-are-deleted)).
Nor does it delete a payment that belongs to no member while it waits here: once closed, such a
payment goes 5 years after it was made.

A payment whose flag you closed doesn't come back for the same reason. If something else happens to
it later (a payment applied before is then refunded, say), it comes back with the new reason.

Neither button applies the payment. While a payment waits here as **Rate not in the level mapping**
or **No single member to match**, the member its card names isn't asked to pay again. My Account and
the Membership page tell them that we have their payment and are checking it, instead of asking them
to renew, and they get neither the reminders to renew nor the email that goes out 14 days after a
membership ended. If you close its flag without applying it, both pages go back to asking them to
renew, and they can get one of those emails the next morning (see
[The emails members get](membership-emails.md#the-emails-members-get)).

## A payment under a member's old address

When the buyer paid with an address a member used to sign in with, the card says so, and
**Member** shows that member with the address they sign in with now. No membership changed yet.

1. Check that the payment is theirs: the buyer's name on the card, the amount and the date, or ask
   the member. Most often it's their own renewal.
2. If it is, select **Apply to this member**. The website records the membership for them, as it
   would have by itself, and the payment leaves the list. The screen says whose membership it went
   to, with the address they sign in with, and until when it runs.
3. If it's someone else's payment (another person now uses that address), don't apply it. Ask the
   website's technical contact to set up that person's membership, then select **Mark resolved**.

If another member has started to sign in with the address the buyer paid with since the payment
was flagged, **Apply to this member** doesn't apply it, neither to the member on the card nor to
anyone else: by now the payment may be the other member's. The screen says so, and the payment
stays on the list as it was. Find out whose payment it is, ask the website's technical contact to
set up that person's membership, then select **Mark resolved**.

Later renewals may come under the old address too, even though the website moved the member's
Zeffy contact to their new address ([Zeffy contacts](zeffy-contacts.md)). Each one waits here for
the same check.

## Adding a new rate

The level mapping says which membership level each rate of the Zeffy membership forms buys. The
Society's membership form has a rate for each level but Sponsor, named after it (Individual, Band,
Business). Sponsors pay on a form of their own, with a rate for each sponsor tier, and every one of
those rates buys Sponsor. If the Society adds a rate to a form, or replaces one to change a price,
the first payment for it comes to the list as **Rate not in the level mapping**. So does a
sponsor's payment until the sponsor form's rates are in the level mapping: choose **Sponsor** for
it.

Administrators:

1. On the payment's card, under **Level for the "…" rate**, choose the level this rate buys. When
   the rate is named after a level, that level is already chosen.
2. Select **Add the rate and apply the payment**.

The rate goes into the level mapping, and the website applies the payment straight away, as it
would have done by itself: it records the membership, makes the account if the buyer doesn't have
one, and sends the welcome email to a new member. The screen says what it did, and the payment
leaves the list. Later payments for the rate are applied by themselves. If nobody signs in with the
buyer's address now but a member used to, the payment stays on the list instead: see [A payment
under a member's old address](#a-payment-under-a-members-old-address).

Membership managers can't change the level mapping. Ask an administrator to add the rate, then
select **Process again** on the payment.

## A check or cash payment recorded in Zeffy by hand

A payment on the list can be one that's already on the member's page as a check or cash payment
marked **Not in Zeffy yet**: someone recorded it in Zeffy by hand ([Payments not in Zeffy
yet](members.md#payments-not-in-zeffy-yet)), at a rate the level mapping didn't have yet, say.
**Process again**, **Add the rate and apply the payment** and **Apply to this member** don't extend
the membership again for it. The website marks the check or cash payment as in Zeffy instead, the
screen says so, and the payment leaves the list. This happens only for a payment recorded by hand
in Zeffy, for the same member, at the level of the check or cash payment.

While such a payment is on the list, the website doesn't add the member's check or cash payment to
Zeffy itself, so Zeffy doesn't get it twice: the member's page gives that as the reason it isn't in
Zeffy yet. If the member's page already shows that check or cash payment as **In Zeffy**, Zeffy may
have it twice: look in Zeffy before you process the payment again.

## Zeffy is checked first

**Process again** and **Add the rate and apply the payment** look the payment up in Zeffy before
they apply it, so they go by what Zeffy says now, not by what it said when the payment was flagged:

- If the payment has been refunded in full, or its dispute lost, it isn't applied. It stays on the
  list, now as **Refunded in full** or **Dispute lost**.
- If someone has deleted it in Zeffy, it isn't applied. It stays on the list, now as **Deleted in
  Zeffy**.
- If Zeffy no longer shows it as paid for another reason, it isn't applied, and the screen says so.
  Look it up in Zeffy, then close its flag.
- If the buyer has cancelled the membership's renewal in Zeffy since paying, the membership is
  still applied, for the year they paid for, but it won't renew by itself.
- If Zeffy can't be reached, nothing changes, and the rate isn't added to the level mapping either.
  Try again in a few minutes.

## The level mapping

Administrators see the whole level mapping below the list: each rate, by its id in Zeffy, with the
level it buys.

![The level mapping: the membership form's three rates, each with its rate id and campaign id, the level it buys, and Save level and Remove buttons, then the Add a rate form](images/level-mapping.png)

- **To change a rate's level**, choose the new level beside it and select **Save level**. The change
  applies to the next payments for that rate. Memberships already recorded keep their level.
- **To remove a rate**, select **Remove**. Its next payments come to the list instead of being
  applied.
- **To add a rate before its first payment**, fill in **Add a rate** with the campaign id and rate
  id from Zeffy and the level, then select **Add rate**. Usually it's easier to wait for the first
  payment and add the rate from its card, which fills in the ids for you.

The website keeps a record of every change to the level mapping, however it's made (adding a rate
from a payment's card included): who made it, when, and the level before and after. There's no
screen for it yet, so ask the website's technical contact if you need to look one up.

## If something doesn't go through

- **"That payment was flagged again while you were looking at it"**: something new happened to the
  payment after your screen showed it, so nothing was done. Read its card again, then decide.
- **"Someone else has already closed that flag"**: another administrator or membership manager got
  there first. Nothing more to do.
- **"It still can't be applied"**: the payment still can't be applied, for the reason in brackets.
  Usually the reason it's on the list hasn't changed yet, for example its rate still isn't in the
  level mapping. It can also be a new one Zeffy shows, such as a full refund: the card then shows
  that reason.
- **"Zeffy no longer has that payment"**: someone deleted it in Zeffy, so it wasn't applied. It's
  on the list now as **Deleted in Zeffy**.
- **"Zeffy's details say it isn't a paid membership payment"**: Zeffy no longer shows the payment
  as paid, so it wasn't applied. Look it up in Zeffy, then close its flag.
- **"… payment wasn't applied: another member signs in with the email address it was paid with
  now"**: since the payment was flagged, another member has started to sign in with the address
  the buyer paid with, so the payment may be theirs. Nothing was applied, and the payment stays on
  the list. See [A payment under a member's old address](#a-payment-under-a-members-old-address).
- **"That didn't work. Please try again in a few minutes."**: the website couldn't finish, for
  example because Zeffy couldn't be reached. Select the button again in a few minutes: a payment is
  never applied twice.
- **"That rate is already in the level mapping, as …"**: someone added the rate at another level in
  the meantime. If that level is wrong, change it in the level mapping, then select **Process
  again**.
- **"The payment is applied, but the welcome email to … didn't go out"**: the membership is
  recorded. The new member can still sign in from the website's sign-in page with the email address
  the message names: the one they sign in with.
