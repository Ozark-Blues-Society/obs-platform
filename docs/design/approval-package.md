# Design Approval package

Backlog D-4, the contract's **Design Approval** milestone ([scope](../spec/scope.md), Milestones):
the home page and the four page templates (Standard, Directory, Band Spotlight, Promo Feature),
for Parker and the board to approve. Approval is a human gate ([HUMAN_GATES](../HUMAN_GATES.md))
and triggers invoice 2. Two revision rounds are included.

## What was approved

- **The package** (PR #27): sample pages at `/design-preview`, in the site's own layout, with
  made-up events, posts, people and venues, on the `develop` branch deploy ([decision
  0010](../decisions/0010-netlify-site.md)). The logo, the colors, the photos and the sponsors came
  from the Society's current website ([decision
  0014](../decisions/0014-brand-assets-from-current-site.md)).
- **Approved:** the board approved it overall on 2026-12-08 ([decision
  0023](../decisions/0023-design-approval-d4.md)).
- **Revision round 1** ([decision 0024](../decisions/0024-board-revision-round-1.md)): everyone
  sees the venue list, and only the booking contacts stay members-only (§1); the home page's
  section 2 got a new look (§3, [below](#revision-round-1-the-home-pages-section-2)).
- **Removed:** once round 1 was done, the sample pages and their made-up content were deleted
  ([decision 0032](../decisions/0032-domains-and-society-email.md), op-ise.13), so they can't
  reach the Society's domain. Their history stays in Git
  (`git log -- 'app/(site)/design-preview/'`). The components below stay.
- **Revision round 2**, if the board asks for one: make the changes in the components below, so
  the home page and the Studio's pages get them.

### Revision round 1: the home page's section 2

The board asked for a more stylistic section 2, the upcoming events right under the hero ([decision
0024](../decisions/0024-board-revision-round-1.md) §3). Of three options (A, Tickets; B, Show bill;
C, Spotlight; PR #172), Parker picked A's tickets on C's navy ([decision
0028](../decisions/0028-home-section-2-tickets-on-navy.md)): each event is a concert ticket, its
date on a brass stub with a tear line, on a navy stage under soft lights that carries the hero's
look on. C's panels aren't used, so section 2 doesn't repeat the hero's Next up panel.

- `HomeUpcomingEvents` (`components/home/home-upcoming-events.tsx`) is section 2 of the home page.
  Under its navy band, the About and blog sections have their own space above (`py-section`).
- The concept's screenshots (`screenshots/01-home.png`, `screenshots/19-home-phone.png`) still show
  section 2 as it was before this round. `screenshots/20-home-section-2-desktop.png` (1440px) and
  `screenshots/21-home-section-2-phone.png` (390px) show it after.
- Axe can't measure text over the stage's lights, so `e2e/home.spec.ts` measures the text right on
  the stage (the eyebrow and the heading) on the page, with the text hidden. On paper, its worst
  case is accent-light at 4.77:1, where the glow and a beam are both at their brightest.

## The new look (January 2027)

After trying the finished site, the board asked for a more artsy look, and the look part of this
approval was reopened ([decision 0042](../decisions/0042-new-look.md)). The layouts above stay. The
colors, the fonts and the surfaces are the new look's, and [Design tokens](tokens.md) has them. So
what this page says of brass, navy, cream and stage lights, here and below, is a record of the first
look, and so are the pictures in `screenshots/`. In the new one:

- The home page's photo is in its own colors, beside the headline on a computer and above it on a
  phone, and the Next up panel sits at its foot.
- Section 2's events are on flat cards, their dates gold for the Society's events and lilac for a
  member's. The tickets and the stage lights (decision 0028) are gone.
- The header's logo is 104px high on phones and 128px on larger screens, as the board president
  asked for a bigger one.

## The brand

Decision 0014's brand, from the Society's current website, until the board sends its own files
([Changing the brand](tokens.md#changing-the-brand)):

- **Logo:** the white version, trimmed and 288px high (`components/layout/obs-logo-white.png`), in
  the site header on every page, 80px high on phones and 96px on larger screens. It was 56px and
  64px until the board asked for a larger one ([decision
  0041](../decisions/0041-board-prelaunch-feedback.md)). The website has no vector version; an SVG
  from the board, or a tracing, would be sharper.
- **Colors:** the blues are the logo's navy, `#003060`, and shades of it, and the text is the logo's
  near-black ([tokens](tokens.md)). The brass, the cream and the fonts stay the concept's.
- **Photos and sponsor logos:** the package's copies were deleted with its sample pages. On the
  site, editors add photos and sponsors in the Studio, and the watermarked photos still need the
  photographer's credit (decision 0014).

## Where it lives now

The home page (P-1) and the Studio's pages (C-2) are built from the package's components, filled
from the Studio.

- **Home** (`components/home/`): `HomePage` draws `/` with `HomeHero` (headline, three buttons and
  the Next up panel), `HomeUpcomingEvents` (section 2: the upcoming events as tickets on a navy
  stage), `HomeAbout` (the first text and photo of the Society's About page), `CardSection` (latest
  posts, while the blog is shown), `SponsorBand` (the featured sponsor's spotlight and every
  sponsor's logo, through `HomeSponsors`) and `MembershipCta` (the brass band). The Donate button
  and `HomeAbout` came after the approval, from the board's feedback (decision 0041).
- **Blocks** (`components/blocks/`): one component per page block, taking plain values.
  `lib/pages/blocks.ts` turns each block of a Studio page into its component's props:

  | Block (`_type`)       | Component                                        | Notes                                                   |
  | --------------------- | ------------------------------------------------ | ------------------------------------------------------- |
  | `heroBlock`           | `HeroBlock`                                      | `headingLevel={1}` when it's the page's first block     |
  | `textBlock`           | `Prose`                                          | Wraps the rendered rich text                            |
  | `imageBlock`          | `ImageBlock`                                     | `image`: `next/image` with `fill`                       |
  | `videoBlock`          | `VideoBlock`                                     | `player`: the YouTube, Vimeo or Bandcamp `<iframe>`     |
  | `upcomingEventsBlock` | `UpcomingEventsBlock`                            | `EventCard` props per event                             |
  | `sponsorStripBlock`   | `SponsorStripBlock`                              | Draws nothing when no sponsor is current                |
  | `tableBlock`          | `TableBlock`                                     | `searchLabel` adds the search box (Directory pages)     |
  | `buttonBlock`         | `ButtonLink` ([components](components.md))       |                                                         |
  | `quoteBlock`          | `QuoteBlock`                                     |                                                         |
  | `formBlock`           | `VolunteerSignupBlock`, `VolunteerForm`          | The volunteer sign-up (P-5), or its placeholder         |
  | `boardListBlock`      | `BoardListBlock`                                 | Draws nothing while nobody is on the board              |

- **Templates** (`components/templates/`): `ContentPage` draws a Studio page at `/<slug>` in
  `PageTemplate`, which opens it with the blue page header (title, intro, and a Members only tag)
  or, when the page starts with a hero, with the hero. Blocks follow at the full width, and each
  sets its own measure: text and quotes stay readable, photos and videos up to 768px, tables,
  events and sponsors full width. The four templates differ in the blocks they start with (the
  concept's), which the volunteer guide suggests for each ([Pages](../volunteer-guide/pages.md)):

  | Template       | Starting blocks                                   | Opens with  |
  | -------------- | ------------------------------------------------- | ----------- |
  | Standard       | Text, photo, button                               | Page header |
  | Directory      | Text, table (searchable)                          | Page header |
  | Band Spotlight | Hero, text, pull quote, video, upcoming events    | Hero        |
  | Promo Feature  | Hero, text, button, sponsor logos                 | Hero        |

## Choices the package made

The specs didn't make these. They were in the package the board approved.

- **The Directory has no "Suggest an addition" form**, though the concept's template listed one:
  the content model's only form is the volunteer sign-up, and the scope names no such form. A line
  of text links to Contact instead. A form would be new scope.
- **Who sees what in the Directory** follows the board's benefits table: everyone sees the venues,
  their addresses and details (revision round 1, decision 0024), and only Band, Business and
  Sponsor members see the booking contact column. Everyone else gets a note saying who sees
  contacts, with a link to sign in for visitors. The directory leaves out what each viewer can't
  see (decision 0001, M-9).
- **The featured sponsor's spotlight is on the home page** (the scope puts it on home and the
  Sponsors page; the concept's home page showed only the logos).
- **Membership starts at $30 a year** (the board's Individual price; the concept said $25).
- **Pages have an intro sentence** under the title, as the concept's do: the page's Intro field
  (C-2). Like the title, it's public, so a visitor sees it above the lock on a members-only page,
  as in the concept's Directory page.
- **Hero blocks darken the photo under their text**, so any photo keeps the text readable: even
  over a white photo, every text keeps WCAG AA contrast at every screen width (measured from
  screenshots). The home hero darkens the text side of its photo and its Next up panel the same way.
- **"Upcoming shows" on a Band Spotlight lists the next events on the calendar**, not only that
  band's: the upcoming events block has no band filter (C-1).
