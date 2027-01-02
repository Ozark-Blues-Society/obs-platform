# Venue directors add events to their venue: design and estimate

[Decision 0024](../decisions/0024-board-revision-round-1.md) §2: the board approved this as a
**Change Order** on the demo call. This note gave the design and an estimate, for Parker to put
the Change Order in writing. [Decision 0030](../decisions/0030-venue-director-events.md) chose
**package A**, for Business and Sponsor members, and it's built (V-2 to V-4). The note is kept as
written, as the record of the design; how it works is in the [README](../../README.md#venue-directors).
Since then, [decision 0041](../decisions/0041-board-prelaunch-feedback.md) opened it to every active
member and made the venue directory members-only, without capacity and pay.

## What is new

The site has no venue section today. A venue is a name, an address and a map link that events point
to, plus an optional row in the venue directory, which decision 0024 §1 makes public. So the Change
Order adds three things:

1. **Venue directors**: members whom an administrator links to a venue.
2. **A page for each venue**, with its details and its upcoming events: the venue's section.
3. **A way for directors to add events** at their venue. An editor reviews each one (package A), or
   they go live at once (package B).

## Roles

| Who            | What they do                                    | How they get it             |
| -------------- | ----------------------------------------------- | --------------------------- |
| Venue director | Adds events at their own venue, from My Account | An administrator links them |
| Administrator  | Links and removes directors (**Roles** screen)  | Existing role               |
| Editor         | Reviews directors' events in the Studio         | Existing role               |

- A venue director isn't a staff role: it opens no admin screen and no Studio.
- A director needs an **active membership**. Recommended: **Business or Sponsor**, the levels the
  board set for venues and businesses ([board decisions](../spec/board-decisions.md) §1). Any level
  costs the same to build: it's the board's call. Only members can sign in anyway, since the site
  has no sign-up.
- A venue can have several directors, and a director several venues.
- **Directors get no Studio account.** Each Studio seat costs $15 a month on Growth ([decision
  0001](../decisions/0001-members-only-storage.md)), and below Enterprise every Studio role covers
  the whole dataset. Only Enterprise's custom roles can limit someone to one venue's events
  (sanity.io/pricing and sanity.io/docs/user-guides/roles, checked 2026-12-11).

## How a director is linked to a venue

- The **Roles** screen gets a **Venue directors** section. An administrator types the member's
  email address, picks the venue from the published venues and selects **Add**. The list shows each
  director with their venue, and a **Remove** link.
- The links are kept in Supabase, in a new table `venue_directors` (the member, the Sanity venue,
  who added the link and when), with row level security. A member reads only their own links;
  administrators read all of them, and only they add and remove links. Tests prove that a member
  can't make themselves a director, or see who directs other venues.
- They aren't kept in Sanity. Any editor can change content there, and who works where is personal
  data, which stays out of content.
- On every event a director sends, the website checks the link, the membership, and that the venue
  is still published. Removing the link, or the membership ending, stops new events at once. Events
  already published stay until an editor takes them down.

## The venue's section: a page for each venue

- `/venues/<venue>`, for example `/venues/old-mill-music-hall`: the venue's name, address and map
  link, the directory details everyone may see (capacity, how it pays, notes), and its upcoming
  events, soonest first, repeating events included.
- The venue directory and every event page link the venue's name to its page. The sitemap lists the
  pages, and the Studio's preview opens them.
- **Booking contacts never appear there.** They stay in the venue directory, for Band, Business and
  Sponsor members only (decision 0001). The page doesn't read them, and a test proves that none
  reaches its HTML or its data.
- **Members-only events don't appear there.** Only members may see where a members-only event
  happens, so those events stay off venue pages. The calendar shows them as it does now.
- Venues get a **Web address** field in the Studio, made from the venue's name.

## How a director adds an event

- My Account gets a **Your venue** card for each venue the member directs: the venue's name, linked
  to its page, and an **Add an event** button.
- **Add an event** opens the form members use to send gigs ([decision
  0003](../decisions/0003-member-gig-submission.md)), with the venue filled in and fixed: title,
  date, start time, price, description and an optional photo, with the same checks.
- The event shows under **My gigs** with where it stands: **Waiting for an editor**, **Published**
  or **Declined**.
- Limits for events at the director's own venue: **20** waiting for an editor at one time and **25**
  a day, still 30 seconds apart, so a venue can send a month of shows in one sitting. Their own gigs
  elsewhere keep the members' limits (5 waiting, 10 a day), counted separately.

## Approval flow

**Package A (recommended): an editor reviews each event.** A director's event arrives in the
Studio's **Member submissions** as a draft, marked as sent by the venue's director, and the
editors get the email they get for members' gigs, once per sitting (below). An editor publishes or
declines it. Why: every published event also goes on the calendar, its feed and the home page,
where the soonest one-off event becomes **Next up**. Decision 0003 already keeps members from
publishing directly, and editors know this review.

**Package B: events go live at once.** An event at the director's own venue is published as soon
as they send it: on the calendar, on the venue's page, and perhaps as the home page's **Next up**.
Editors get an email, once per sitting (below), and can change or unpublish any of them in the
Studio. The director can take their own event off the calendar from My Account. This changes
decision 0003's rule for directors at their own venue.

**The editors' email, once per sitting.** A member's gig emails every editor. A director can send
20 events in one sitting: 20 emails for each editor, while Resend's free plan sends 100 emails a
day, sign-in emails included. So a director's event emails the editors only when none of the
director's other events at that venue is waiting for an editor (A and C: the count the limit of 20
already makes), or only for their first event at that venue in an hour (B). No extra hours.

## How this relates to member gig submission (decision 0003)

|                     | Member gigs (decision 0003, built)     | Venue director events           |
| ------------------- | -------------------------------------- | ------------------------------- |
| Who                 | Active Band, Business, Sponsor members | Members linked to a venue       |
| Where               | Any venue, or a new one                | Their own venue only            |
| Review              | An editor publishes or declines        | The same (A), or none first (B) |
| Waiting at one time | 5                                      | 20 at their venue               |
| Where it shows      | Calendar, event page, home page        | The same, plus the venue's page |

It extends the gig submission rather than adding a second system: the same form, checks, Studio
list, editors' email and **My gigs**. A Business member who isn't a director sends gigs as now, and
a director sends a gig at another venue the same way.

## Not included

- Editing or cancelling an event once sent. Directors ask an editor, as members do now (package B
  adds taking their own event off the calendar).
- Repeating events from the form: an editor sets **Repeats** when reviewing.
- Members-only events, Zeffy ticket sales, and new venues from the director's form.
- Emails to directors. They see where each event stands on My Account, as members do.

## Estimate

Hours, each including tests, review and the volunteer guide. No new service and no monthly cost.

| Bead | Work                                                    |      A |      B |      C |
| ---- | ------------------------------------------------------- | -----: | -----: | -----: |
| V-2  | Director links: table, security and tests, Roles screen |      6 |      6 |      6 |
| V-3  | Venue pages (C: a venue filter on the calendar instead) |      7 |      7 |      3 |
| V-4  | Directors add events: Your venue card, form, limits     |      7 |     13 |      7 |
|      | **Total**                                               | **20** | **26** | **16** |

- **A** (recommended): venue pages, and an editor reviews each event.
- **B**: venue pages, and events go live at once. The 6 more hours publish the event, let the
  director take it down from My Account, and tell the editors.
- **C**, the smallest: no venue pages. A venue's section is the calendar showing only that venue's
  public events (`/events?venue=…`), linked from the directory. An editor reviews each event.

## Launch

Launch 2 (label `launch-2`). Launch 1 is on 2026-12-11 (decision 0002), and nothing is built
before the Change Order is in writing.

## Epic and beads

Epic op-zn0r4, **V — Venue director events**, in [the backlog](../backlog.md) as section V:

- **V-1** op-zn0r4.1 🧑: the Change Order in writing, and the answers below. V-2, V-3 and V-4 wait
  for it.
- **V-2** op-zn0r4.2: venue director links.
- **V-3** op-zn0r4.3: venue pages. It also waits for op-ajiwq, which makes the venue list public.
- **V-4** op-zn0r4.4: directors add events. It needs V-2 and V-3.

The beads describe package A. V-1's description says what changes in them for B or C, or for any
level.

## Open questions for Parker

1. **Which package:** A (recommended, 20 hours), B (26 hours) or C (16 hours)?
2. **Which levels can be venue directors:** Business and Sponsor (recommended), or any level? The
   price is the same.
