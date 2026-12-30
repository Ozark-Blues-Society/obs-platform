# Member groups in MailerLite

For the newsletter writer, the membership manager and administrators. The website keeps seven
groups in the Society's MailerLite account up to date with its members, so you can send a campaign
to just the members who need it. There's nothing to press: the website updates the groups itself.

Two more groups, **Newsletter** and **Event announcements**, hold what people chose to get (see
[The two lists people choose](#the-two-lists-people-choose)).

## The groups

Their names start with "Website:", so they sit together in MailerLite's list of groups.

| Group                       | Who's in it                                              |
| --------------------------- | -------------------------------------------------------- |
| Website: Active members     | Members whose membership ends more than 30 days from now |
| Website: Expiring members   | Members whose membership ends within 30 days             |
| Website: Lapsed members     | Members whose membership has ended                       |
| Website: Individual members | Individual members whose membership hasn't ended         |
| Website: Artist members     | Artist members whose membership hasn't ended             |
| Website: Sponsor members    | Sponsor members whose membership hasn't ended            |

Every member is in one of the first three groups, the one for their status (see
[Membership statuses and automatic emails](membership-emails.md)). Until their membership ends,
they're also in their level's group. When it ends, they move to **Website: Lapsed members** and
leave their level's group. Someone who signed up on the website but has never paid isn't in any.

Members on yearly auto-renew are in **Website: Expiring members** in their last 30 days too, like
on the website. Their card is charged on its own, so a "please renew" campaign isn't for them.

The groups follow the statuses every morning at about 7 AM (8 AM in summer). A change to a
membership, such as a payment, shows in the groups by the next morning at the latest.

## The two lists people choose

| Group               | What goes to it                         | Who's in it                                          |
| ------------------- | --------------------------------------- | ---------------------------------------------------- |
| Newsletter          | The monthly newsletter                  | People who signed up on the home page, and members   |
| Event announcements | Shows and events, as they're announced  | Members                                              |

- **Visitors** sign up for the newsletter on the home page, in the **Get our newsletter** box.
  MailerLite emails them a link to confirm their address, and they're on the list once they do. So
  that no script can make the Society email strangers, the box passes on one signup per address a day,
  five per internet connection and 100 in all, and says the same to everyone. Someone who signed up
  but got no email can try again the next day, or ask you to add them. At a show, everyone on the
  venue's Wi-Fi shares one internet connection, so take addresses on paper there.
- **Members** are on both lists from the day the website first adds them to MailerLite, unless
  their membership had already ended. They aren't asked to confirm their address: they gave it to
  the Society when they joined. They switch each list off or on in My Account, under
  **Newsletter and announcements**.
- **MailerLite keeps the choices.** My Account shows what MailerLite has, so it always matches
  MailerLite's own unsubscribe link. Someone who unsubscribed gets nothing from any group; a member
  who changes their mind turns a list on in My Account.
- **Don't put people on these lists by hand**, unless they asked you to. The website never puts a
  member back on a list they left.

## Sending a campaign

In MailerLite, when you get to **Select recipients** for a campaign, choose the group it's for:

- The monthly newsletter: **Newsletter** only (see [Monthly email digest](monthly-digest.md)).
- An announcement of a show or an event: **Event announcements** only.
- Something about the membership itself, such as a reminder to renew: the member group it's for,
  like **Website: Expiring members**, or **Website: Lapsed members** to invite back those whose
  membership has ended.

Send newsletters and announcements only to their list: the member groups include people who
switched them off. For an announcement meant for some members only, such as sponsors, make a
MailerLite segment of the people in both **Event announcements** and the member group, here
**Website: Sponsor members**, and send to the segment.

Adding someone to a group sends them nothing. Only a campaign or an automation sends emails.

## Leave these groups to the website

- **Don't add or remove people in them by hand.** The website wouldn't know, and the group would
  stay wrong for that person.
- **Don't rename or delete them.** The website finds them by name. If one is missing, it makes a
  new one with the same name the next morning and puts the members back in it. A renamed group
  stops being updated.
- **Unsubscribe, don't delete.** To stop emails to someone, unsubscribe them in MailerLite.
  Unsubscribed people stay in the groups, but campaigns skip them, and the website never subscribes
  them again. Someone deleted from MailerLite comes back, as an active subscriber, the next time
  their membership changes.

## What the website sends MailerLite

- Each member's email address, first name and last name, and which of these groups they're in.
  When a member changes their address or name on the website, it changes in MailerLite too.
- The first time it adds a member, it puts them on the two lists too, unless their membership has
  ended. After that, only the member changes their lists, in My Account.
- It adds members as active subscribers, with no email asking them to confirm their address, even
  though MailerLite asks visitors who sign up on the home page to confirm theirs. A member who signed
  up there and never confirmed becomes active too.
- Members already in MailerLite, from the mailing list for example, keep their other groups.
  Someone who unsubscribed stays unsubscribed and isn't put on the lists.
- Someone who stops being a member, say after a refund, leaves the website's groups and stays in
  MailerLite with their other groups.

The website starts doing this once a technical volunteer connects it to the Society's MailerLite
account (see "MailerLite member groups" and "Newsletter signup and email switches" in the README).
Until then the home page has no newsletter box. The member groups appear the morning after; the two
lists appear with their first members, or the first visitor who signs up.
