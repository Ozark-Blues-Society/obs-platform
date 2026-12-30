# Membership statuses and automatic emails

For the membership manager and administrators. The website keeps each membership's status up to
date and emails members about renewing on its own, every morning. There's nothing to press. This page
explains what members receive and when, so you can answer their questions.

## What each status means

The status is worked out from the date a membership ends. It's updated every morning at about 7 AM
(8 AM in summer).

| Status   | Means                                                                  |
| -------- | ---------------------------------------------------------------------- |
| Active   | The membership ends more than 30 days from now.                        |
| Expiring | It ends within 30 days. Members on yearly auto-renew show this too.    |
| Lapsed   | It has ended. There's no grace period: members-only access stops then. |

Members-only pages, events and files close at the exact moment a membership ends, even though the
status may say "Expiring" until the next morning.

## The emails members get

| When                               | Email                                               | Who gets it                      |
| ---------------------------------- | --------------------------------------------------- | -------------------------------- |
| 30 days before it ends             | "Time to renew your Ozark Blues Society membership" | Members not on yearly auto-renew |
|                                    | "Your Ozark Blues Society membership renews on …"   | Members on yearly auto-renew     |
| 7 days before it ends              | "Last reminder: your membership ends on …"          | Members not on yearly auto-renew |
|                                    | "Reminder: your membership renews on …"             | Members on yearly auto-renew     |
| 14 days after it ended (sent once) | "Your Ozark Blues Society membership has ended"     | Members not on yearly auto-renew |
|                                    | "Your Ozark Blues Society membership didn't renew"  | Members on yearly auto-renew     |

The emails to members not on auto-renew have a button to renew on the website. When a member renews,
their membership gets a new end date, and the reminders come again before that one. An Artist's two
reminders also say that their listing in the Artist Directory is removed when the membership ends,
and comes back when they renew as an Artist member.

Members on yearly auto-renew have nothing to do, so their two emails before the membership ends are
notices, not reminders: they say the membership renews by itself on that date, and nothing asks them
to pay. Each notice links to Zeffy, the service that takes our payments, where the member can update
their card or turn auto-renew off (see [How members join and renew](joining.md)). A member who turns
auto-renew off after the first notice gets the last reminder to renew 7 days before, not a second
notice, once the website hears of the change (see
[The member list](members.md#what-each-status-means)).

If Zeffy can't take the renewal payment (the card has expired, for example), the membership ends on
its renewal date like any other. Zeffy tries the payment again 4 or 5 times, about 4 days apart, then
cancels the renewal (see Zeffy's help page
[How can I edit or cancel my recurring payment](https://support.zeffy.com/how-can-i-edit-or-cancel-my-recurring-payment-donation-or-membership-2seoj)).
A member who renews on the website in the meantime starts a second membership, and could pay twice.
So the button in their email 14 days after goes to Zeffy, to update their card, and Zeffy then tries
the payment again. A line below the button sends them to the website if Zeffy has already cancelled
the renewal. My Account and the Membership page tell them the same as soon as their membership ends.

A member who has paid isn't asked to pay again while their payment waits on the
[Payment review](payment-review.md) screen as **Rate not in the level mapping** or **No single member
to match**, with their name beside **Member**. They get no reminder to renew, and no email 14 days
after their membership ended. Members on yearly auto-renew still get the two notices before their
renewal date, which ask for nothing.

- **Once you apply the payment**, their membership has a new end date, and the reminders come again
  before that one.
- **If you close its flag without applying it**, the emails start again the next morning. The member
  gets the one for that day, unless they've had it: the first reminder if 8 to 30 days are left, the
  last one if 7 or fewer are, and the email after the end if the membership ended 14 to 20 days ago.

Only a payment made in the six months before the membership ends, or after that, holds the emails
back: an older one wasn't for this renewal.

## When Zeffy sends the reminders instead

Zeffy's membership form has renewal reminders of its own: the **Yearly membership expiration
reminder**, for members not on auto-renew, and the **Yearly membership auto-renew reminder**,
which tells members on auto-renew that their card will be charged. Zeffy sends each one 30 days
before a membership ends, unless the Society changes the day or turns it off. Both are in Zeffy's
dashboard, under **Campaigns**: press the pencil next to the membership form, then open **Set up
automated communications** (see Zeffy's help page
[Set up membership renewal reminder emails](https://support.zeffy.com/set-up-membership-renewal-reminder-emails-ks5to)).

So the Society uses either the website's reminders or Zeffy's, never both at once:

- **The website's** (the usual way): leave **Zeffy sends renewal reminders** off, and turn both of
  Zeffy's reminders off. If Zeffy's stay on, members who paid on Zeffy get two emails 30 days
  before their membership ends.
- **Zeffy's**: turn both of Zeffy's reminders on, then an editor turns on **Zeffy sends renewal
  reminders** in the Content Studio, under **Site settings → Membership** (see
  [Site settings](site-settings.md)), and presses **Publish**. From the next morning, the website
  sends none of the four emails above that come before a membership ends, to anyone. The note 14
  days after a membership ends still goes out.

Zeffy only reminds members it has a membership for: those who paid on Zeffy, or whom the Society
added to the form by hand. While the switch is on, a member whose membership isn't in Zeffy (for
example, one moved over from ClubExpress but not added to Zeffy) gets no reminder at all.

Turned off again, the website's emails start the next morning, and members whose membership ends
within 30 days get the one they missed (the 7-day one, if it ends within a week), even if Zeffy
already reminded them.

## Questions members ask

- **"I renewed, but I got a reminder."** The reminder may have gone out the same morning, before
  they paid. Once their payment is recorded, the new end date stops any more reminders. While it
  waits on the [Payment review](payment-review.md) screen with their name, none goes out either.
- **"I never got a reminder."** Check the date their membership ends, whether a payment of theirs
  waits on the [Payment review](payment-review.md) screen (above), whether **Zeffy sends renewal
  reminders** is on in Site settings (then the reminders come from Zeffy), and their spam folder.
  Emails come from the Society's no-reply address; replies to it aren't read. Members on yearly
  auto-renew get the two notices instead (above).
- **"Do I need to pay? I'm on auto-renew."** No: Zeffy renews their membership on its renewal
  date. To change the card it's charged to, or to stop it renewing, they sign in to Zeffy with the
  email address they paid with, from the link in the notice or on their My Account page.
- **"I'm on auto-renew, but my membership ended."** First look for their payment on the
  [Payment review](payment-review.md) screen. If it's there, Zeffy took it, and their membership
  runs again once you apply it. If it isn't, Zeffy couldn't take the renewal payment (above), and
  they update their card on Zeffy. If Zeffy has already cancelled the renewal, they renew on the
  website instead. In the Society's Zeffy dashboard, a cancelled renewal shows as **Stopped**.

The emails come from the website's email service. A technical volunteer can see each one in the
service's dashboard (Resend).
