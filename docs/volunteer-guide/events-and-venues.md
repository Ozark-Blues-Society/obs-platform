# Events and venues

Add an event once and it shows on the calendar, on its own event page, on its venue's page and on
the home page. Members can send their gigs too, and venue directors their venue's events: see
[Gigs members send](#gigs-members-send) and
[Events venue directors send](#events-venue-directors-send).

## Adding an event

Open **Events** and select **+** (Create).

![An event's form in the Content Studio, next to the list of events: its title, web address and date and start time, with the Publish button at the bottom](images/studio-event.png)

- **Title**: the event's name as the calendar shows it.
- **Web address**: press **Generate**. The event page lives at `/events/<web address>`.
- **Date and start time**: always in Central Time, whatever time zone your computer is in.
- **Repeats**: choose **Every week, on the same weekday** or **Every month, on the same weekday**
  for a regular event such as a jam, then set its **Last date**. Weekly events repeat on the same weekday. Monthly events keep the first
  date's weekday and its place in the month: if the first date is the first Friday, it repeats on
  every first Friday. A first date on the 29th, 30th or 31st repeats on the last such weekday of
  each month (the last Friday, say), since most months have no fifth one. The calendar shows every
  date up to and including the last date, which has to be after the first date.
- **Venue**: pick the venue from the list. If it isn't there yet, create it right there and fill
  in its name, web address (press **Generate**), address and map link: see [Venues](#venues).
  Leave the venue empty for a private gathering whose address goes out by email.
- **Category**: Concert, Jam, Workshop or Society. Visitors can filter the calendar by category.
- **Price**: what visitors pay, as you'd say it: `$15`, `Free`, or `$10 at the door`.
- **Members' price**: optional, for example `$10`. Signed-in members see it highlighted.
- **Who can see this event?**: see [Who can see it](content-studio.md#who-can-see-it). Visitors
  who can't see a members-only event still see its title and date, but not the place or details.
- **Photo**: optional, but it makes the event page much better. It's shown at the top of the
  event page (the calendar shows dates, not photos), and in the preview when someone shares a link
  to the event. Drag the circle onto the important part of the photo so it crops well on phones,
  computers and previews. Everyone sees it, even on a members-only event, so pick one that's fine
  for the public.
- **Description**: optional. Write it in the Studio, or paste it from Word or Google Docs and the
  formatting comes along. Add photos and videos between paragraphs, as on a page; each photo
  needs alt text.
- **Zeffy ticket sale**: optional, for an event with tickets sold on Zeffy. See
  [Selling tickets on Zeffy](#selling-tickets-on-zeffy).

## Selling tickets on Zeffy

When an event's tickets are sold on Zeffy, link the event to its ticket sale there. The event page
then shows a **Buy tickets** button, which opens the ticket sale on Zeffy, and the ticket prices
from Zeffy (see [What the event page shows](#what-the-event-page-shows)).

1. Set up the ticket sale on Zeffy first, in the Society's Zeffy account.
2. Open the event in the Content Studio. Under **Zeffy ticket sale**, a list shows the Society's
   ticket sales on Zeffy with their dates, the newest first. **Next** and **Previous** go through
   the list ten at a time.
3. Select **Link** next to the event's ticket sale. The Studio fills in the ticket sale's web
   address and its Zeffy campaign code, which the ticket prices come from.
4. Publish.

To link another ticket sale instead, select **Link** next to it. To take the link away, select
**Remove the ticket sale**.

The list leaves out the membership form (Zeffy keeps it as a ticket sale too), archived ticket
sales, and ones that don't have a public page on Zeffy yet. A ticket sale you've just set up on
Zeffy can take a minute to show up: select **Refresh**.

**The list needs your website sign-in.** The Studio gets it from the website, which shows it only
to editors and administrators. If the Studio asks you to sign in, select **Sign in to the website**
(it opens a new tab), sign in with your editor account, come back to the event and select **Try
again**.

**When there's no list**, the Studio says why: you aren't signed in to the website, your website
account doesn't have the Editor role, or Zeffy isn't connected (before the Society's Zeffy account
is connected to the website, or when Zeffy isn't answering). You can still link the event: open the
ticket sale's page on Zeffy, copy its address (it starts with `https://www.zeffy.com/`) and paste
it into **Ticket sale's web address**. A pasted address has no campaign code, so once the list is
back, pick the ticket sale from it to add the code. The Studio warns you if an address isn't on
zeffy.com, in case you copied another page by mistake: the event page offers Buy tickets only for a
ticket sale on Zeffy.

### Importing a ticket sale as a draft event

When a ticket sale is set up on Zeffy before its event is on the website, the Studio can make the
event for you, as a draft:

1. Open **Import from Zeffy** at the top of the Studio. It lists the Society's ticket sales on Zeffy
   that no event links to yet, the newest first, with their dates (in Central Time) and what
   importing each one makes.
2. Tick the ticket sales to import, then select **Create draft events**.
3. The Studio makes the drafts and lists them, each with a link that opens it. A draft has the
   ticket sale's title, its description from Zeffy (plain paragraphs: add any bold text or links
   again), its date and time, a web address made from the title, **Who can see this event?** set to
   Everyone, and its **Zeffy ticket sale** filled in.
4. Open each draft, add the **Venue** and the **Category** (the Studio marks Category in red until
   you do), check the rest, then **Publish**. Nothing is published until you do.

How Zeffy's dates become events:

- One date: one event.
- Several dates a week apart, or on the same weekday of each month (every first Friday, say), all at
  the same time: one event that repeats, from the first date to the last, as **Repeats** says.
- Other dates, such as a Friday and a Saturday: one draft for each date, whose web address ends with
  its date. To list them as one event instead, keep one draft, change its date or **Repeats**, and
  delete the others.
- No date on Zeffy: one draft without a date, for you to fill in.

A ticket sale that an event links to (picked or pasted under **Zeffy ticket sale**, in a published
event or a draft) isn't in the list, so importing again never makes a second event. Once no event
links to a ticket sale any more (you deleted its imported drafts, say), it's back in the list. When
another event already has the web address an import made from the title, the import adds the date to
it; if the Studio still marks the web address in red, change it before you publish.

Like the list under **Zeffy ticket sale**, the import needs your website sign-in, as an editor or
administrator: if it asks you to sign in, select **Sign in to the website**, then **Try again**.
Before the Society's Zeffy account is connected to the website, it says Zeffy isn't connected, and
you make events yourself as usual. The website only reads from Zeffy: importing changes nothing
there.

### What the event page shows

- **Buy tickets** opens the ticket sale's page on Zeffy, where people pay. A line under it says
  tickets are sold on Zeffy.
- **Tickets** lists each ticket type from Zeffy with its price ("$20", "Free", "Pay what you can"),
  its description on Zeffy, whether it's an add-on, and until when an early-bird price is on sale.
  It never says how many tickets are left. A change of price on Zeffy shows within about five
  minutes.
- The event's own **Price** stays on the page as you wrote it, so keep it in step with Zeffy's
  prices.
- A pasted address has no campaign code, so the page shows Buy tickets without the prices until you
  pick the ticket sale from the list. While Zeffy isn't connected to the website, or isn't
  answering, the page shows Buy tickets without the prices too.
- Once the event is over, the page offers neither.
- Like the rest of a members-only event, its ticket sale only goes to people who can see the event:
  visitors see neither Buy tickets nor the prices.

### Members' tickets on My Account

Members who buy tickets on Zeffy find them on their **My Account** page, under **My tickets**: each
ticket sale, the day they bought it, how many tickets of each kind, whether the payment is still
pending or was refunded, and a link to Zeffy's receipt when Zeffy has one. There's nothing to set
up: the list comes from Zeffy.

- Only tickets bought with the email address the member signs in with show there. If a member says
  a purchase is missing, ask which address they bought it with.
- A purchase can take a minute to show up.
- Membership payments and donations don't show there, only tickets.
- While Zeffy isn't connected to the website, My Account has no **My tickets**. When Zeffy isn't
  answering, it says the tickets can't be shown right now.

## The calendar

The **Events** page (`/events`) shows a month at a time, as a grid or as a list, with arrows to the
months before and after. Visitors can filter it by category and search it; the address keeps their
choices, so a link to "jams in March" works. Repeating events appear on every date, up to their last
date. **Coming up** beside it lists each event once, at its next date: the next five, or every one
that matches a search.

**Search** looks for each word in an event's title, its category, and its venue's name and address,
but not in its description. So put the act's name in the title, and the town in the venue's address:
that's how people find an event by its town. A visitor who can't see where a members-only event is
can't find it by its place either.

**Who posted it**: every event on the page is marked as posted by the Blues Society (a square with a
star) or by a member (a circle with a person), each in its own color, and a key above the calendar
explains the marks. The mark follows how the event arrived, so there's nothing to set. Events you
add in the Studio are the Society's. [Gigs members send](#gigs-members-send) and [events venue
directors send](#events-venue-directors-send) are a member's, also after you edit and publish them.
A copy made with **Duplicate** keeps the mark of the event it came from, so start the Society's own
events from scratch, not from a member's gig. The page never names the member.

**The artist's photo**: a gig an Artist member sends shows the photo from their listing in the
[Artist Directory](artist-directory.md), under the date, in **List** and in **Coming up**. It's there
only while anyone can see the listing: it goes when the artist opts out, an administrator hides the
listing or the membership ends, and comes back with the listing. There's nothing to set, and it
isn't the event's own **Photo**. An event a venue director sends doesn't show one, because the
director's own act may not be the one playing.

Everyone can subscribe to the calendar in Google Calendar, Apple Calendar or Outlook, with the
links under Coming up: new and changed events then show up in their own calendar app by
themselves, usually within a few hours. The subscription has every event from the last 30 days and
the next two years. Members-only events are in it with their title, date and prices only, never
the venue or the description, even for members.

## The home page

The home page fills itself from the calendar. **Next up**, at the top beside the headline, shows
the soonest event that doesn't repeat, so the weekly jam doesn't take that spot every week. If
every coming event repeats, it shows the soonest one. **Upcoming events** below lists the next
three others, each once, at its next date, repeating events included. A members-only event shows
there for everyone with its title, date and a **Members only** tag; visitors see "Location visible
to members" instead of the venue.

## The event page

Every event has its own page at `/events/<web address>`. It opens with the event's photo, then
shows the date and time, the venue with its address and map link, the prices and the description.
The venue's name links to [the venue's page](#the-venues-page).
A member who is signed in sees their price highlighted. A repeating event's page says how it
repeats and lists its next dates.

**Add to calendar** gives a calendar file that Google Calendar, Apple Calendar and Outlook open. A
repeating event goes in with all its dates, up to the last date. Events have a start time but no
end time, so calendars show each one as two hours long.

Visitors who can't see a members-only event still see its title, photo, date, time and prices,
with "Location visible to members" and a sign-in prompt in place of the venue and the
description. They can't add it to a calendar.

## Venues

A venue holds a name, a web address, an address and a map link, typed once and reused by every
event there. Open **Venues** to fix a typo or add a map link; every event at that venue picks up
the change.

- **Name**: the venue's name, as event pages and the calendar show it.
- **Web address**: press **Generate** to make it from the name. The venue's page lives at
  `/venues/<web address>`. No two venues can have the same one.
- **Address** and **Map link**: shown on the venue's page and on its events' pages. Members see the
  address in the [venue directory](#the-venue-directory) too. Put the town in the address: the
  calendar's search finds events by it.

Everything on a venue is public, so never put booking contacts there. They go in the venue's
directory entry, where only members see them. For the same reason,
don't make a venue for a private gathering: leave the event's venue empty, and send the address
by email.

Venues made before venue pages came along have no web address yet, so they have no page and
nothing links to one. Open each one, press **Generate** next to **Web address**, and select
**Publish**. The Studio won't publish any other change to a venue until it has a web address.

### The venue's page

Every published venue has its own page at `/venues/<web address>`, open to everyone. It shows:

- the venue's name, address and map link;
- its coming events that everyone can see, soonest first: every date of a repeating event, up to
  a year ahead and at most the next 30 dates, each linking to its event page, with a link to the
  full calendar;
- to members whose membership is active, the notes from its directory entry, if it has one.

Event pages and the venue directory link the venue's name to its page. The page is listed for
search engines once the venue has an event that everyone can see. A link to it shows the venue's
name and address.

It never shows a booking contact, not even to members: contacts stay in the venue directory. It
never lists a members-only event either, not even to members who can see the event: only members
may know where one happens, and the page lists the same events for everyone. A venue that's only a
draft has no page until you publish it; a preview from the Studio shows it.

## Gigs members send

Members can send their own gigs from My Account (**Submit a gig**), at every level, while their
membership is active. Nothing they send goes on the website by itself: each gig arrives in
**Events** as a draft, for an editor to check and publish.

A member's gig is an ordinary event draft with two extra fields at the top, which the website
fills in and you can't change:

- **Submitted by**: the member's name, as their profile had it, and their account on the website.
- **Submission status**: **Waiting for an editor** until the gig has been reviewed.

When the website deletes a member's account, 5 years after their membership ended, it clears
**Submitted by** on the gigs they sent. The events stay as they are, in the calendar's history
([When a former member's records are deleted](members.md#when-a-former-members-records-are-deleted)).

The member gave the title, the date and start time, the venue, the price, a description and, if
they wanted, a photo with a description of it for people who can't see it. The website filled in
the rest, so the draft is ready to publish: category **Concert**, **Does not repeat**, open to
**Everyone**, and a web address made from the title and the date. Check it as you would an event
of your own, change anything that needs it (another category, a members' price, a better photo
crop), then publish it.

Each member sees their gigs on My Account, under **My gigs**, with where each one stands:
**Waiting for an editor**, **Published** or **Declined**. A member can have up to five gigs
waiting at one time, and can send another only once an editor has dealt with one of them, so
don't leave a gig waiting that you won't publish. The website also keeps each member's gigs at
least 30 seconds apart, and takes at most ten from them in a day.

If the member's venue wasn't on the list, they typed in its name, address and, perhaps, a map
link, and the website made the venue as a draft too, with a web address made from the name. Open
it from the event's **Venue** field, check it (if the Studio says another venue has that web
address already, change it), and publish it first: the Studio publishes the event only once its
venue is published.
If the venue is in the Studio already under another name, pick that one in the event's **Venue**
field instead, and delete the new venue's draft.

### Reviewing a member's gig

When a member sends a gig, everyone with the **Editor** role on the website (see
[Roles](roles.md)) gets an email: the gig's title, date and time, its venue, who sent it, and a
**Review it in the Studio** button that opens the gig in the Studio (you'll need your Studio
sign-in). Every editor gets it, so agree among yourselves who looks at which.

In the Studio, **Member submissions**, just under **Events**, lists the gigs still waiting for an
editor, the soonest first. A gig leaves the list once one of you publishes it or declines it.

- **Publish** it when it's ready. Its **Submission status** becomes **Published**. If its venue is
  new, publish the venue first (see above): until then the **Venue** field says **Referenced
  document must be published**, and **Publish** stays off.
- **Decline** it if it doesn't belong on the calendar: open the menu next to **Publish** (the
  **...** button), select **Decline**, then **Decline the gig**. Its **Submission status** becomes
  **Declined**. It stays in **Events** as a draft and never goes on the website. If it brought a
  new venue you don't want, delete that venue's draft too.

Publish or decline a member's gig rather than deleting it, so the member can see what happened.
Use **Publish** itself, not a schedule or a release: only **Publish** marks the gig published, which
is why **Schedule** isn't offered on a gig still waiting. If a member's gig was published another
way, it stays in **Member submissions** saying **Waiting for an editor**: change anything in it,
then select **Publish**.

If you take a member's gig off the calendar later with **Unpublish** (the show is off, say), My
Account shows it to the member as **Declined**, and it no longer counts toward their five gigs
waiting. To put it back, select **Publish** again.

### Events venue directors send

A [venue director](roles.md#venue-directors) adds events at their own venue from My Account
(**Add an event**, on their venue's card). Those arrive as members' gigs do, with the venue filled
in, and you review them the same way: **Publish** or **Decline**, from **Member submissions**. Once
published, an event shows on the calendar and on [the venue's page](#the-venues-page).

What's different:

- **Who sent it:** the list says **Venue director** after the event's date, and the event names the
  venue under **Submitted by**, in **Director of**. A gig the director sends with **Submit a gig**
  is a member's gig like any other.
- **How many:** a director can send a month of shows in one sitting: up to 20 waiting at one time
  and 25 in a day, for each venue they direct. Their own gigs are counted separately.
- **One email, not twenty:** you get an email when the first one arrives. You won't get another
  about that director's events at that venue until every one that's waiting has been published or
  declined, so look through the whole list. Decline any you won't publish, even once its date has
  passed: one left waiting keeps the next ones from emailing you.

The director sees where each event stands on My Account, under **My gigs**. They can't change or
cancel an event they've sent, so expect to hear from them when something changes.

## The venue directory

The venue directory is a list of venues that book blues, with who to contact. It's for **members**
only, at every level, while their membership is active. Each row is a **Directory entry**:

- **Venue**: pick the venue, or create it there. The row shows the venue's name, linked to
  [its page](#the-venues-page), and its address, and the rows are in order of venue name. An
  entry with no venue picked doesn't show.
- **Booking contact**: the **Phone** and **Contact name** of whoever books the music, a person or a
  desk.
- **Notes**: tick everything that's true of the venue: **House PA**, **Seasonal**, **Outdoor**,
  **Smoking venue**, **All ages** or **Other**. Ticking **Other** opens a text box for what the
  other ticks don't cover, such as "Acoustic and duo acts only". Members see those words in place
  of "Other". If you untick it, the words stay in the Studio but leave the website.

To show the directory on the website, add a **Table** block to a page (usually one built from the
Directory template) and set **What the table shows** to **The venue directory**. The rows fill
themselves from the directory entries, with a search box above them. Set the page's **Who can see
this?** to **Everyone**, so visitors can find it and see how to join. Who sees what:

| Who                                | What they see                                                                                                        |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Members whose membership is active | Every venue: its name, address, phone, contact name and notes, with the search box                                   |
| Everyone else, visitors included   | A short message that the directory is for members, with a way to sign in, join or renew. No search box and no venues |

The website leaves out the directory before it sends the page to anyone who may not see it, so it
can't be found in the page's code either. A preview link doesn't change this: to see the directory
in a preview, sign in to the website as a member whose membership is active.
