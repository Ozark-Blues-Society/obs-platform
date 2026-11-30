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

| When                   | Email                                                       | Who gets it                         |
| ---------------------- | ----------------------------------------------------------- | ----------------------------------- |
| 30 days before it ends | "Time to renew your Ozark Blues Society membership"         | Members not on yearly auto-renew    |
|                        | "Your Ozark Blues Society membership renews on …"           | Members on yearly auto-renew        |
| 7 days before it ends  | "Last reminder: your membership ends on …"                  | Members not on yearly auto-renew    |
|                        | "Reminder: your membership renews on …"                     | Members on yearly auto-renew        |
| 14 days after it ended | "Your Ozark Blues Society membership has ended" (sent once) | Every member whose membership ended |

The reminders and the lapsed note have a button to renew on the website. When a member renews,
their membership gets a new end date, and the reminders come again before that one.

Members on yearly auto-renew have nothing to do, so their two emails are notices, not reminders:
they say the membership renews by itself on that date, and nothing asks them to pay. Each notice
links to Zeffy, the service that takes our payments, where the member can update their card or turn
auto-renew off (see [How members join and renew](joining.md)). A member who turns auto-renew off
after the first notice gets the last reminder to renew 7 days before, not a second notice, once the
website hears of the change (see [The member list](members.md#what-each-status-means)).

## When Zeffy sends the reminders instead

Zeffy can send its own renewal reminders. If the Society would rather members got Zeffy's, an
editor turns on **Zeffy sends renewal reminders** in the Content Studio, under **Site settings →
Membership** (see [Site settings](site-settings.md)), and presses **Publish**. From the next
morning, the website sends none of the four emails above that come before a membership ends, to
anyone, so members don't get Zeffy's reminders and the website's too. The note 14 days after a
membership ends still goes out.

Turn it on only once Zeffy is set up to send them: otherwise members get no reminder at all. Turned
off again, the website's emails start again the next morning, and members whose membership ends
within 30 days get the one they missed (the 7-day one, if it ends within a week).

## Questions members ask

- **"I renewed, but I got a reminder."** The reminder may have gone out the same morning, before
  they paid. Once their payment is recorded, the new end date stops any more reminders.
- **"I never got a reminder."** Check the date their membership ends, whether **Zeffy sends renewal
  reminders** is on in Site settings (then the reminders come from Zeffy), and their spam folder.
  Emails come from the Society's no-reply address; replies to it aren't read. Members on yearly
  auto-renew get the two notices instead (above).
- **"Do I need to pay? I'm on auto-renew."** No: Zeffy renews their membership on its renewal
  date. To change the card it's charged to, or to stop it renewing, they sign in to Zeffy with the
  email address they paid with, from the link in the notice or on their My Account page.

The emails come from the website's email service. A technical volunteer can see each one in the
service's dashboard (Resend).
