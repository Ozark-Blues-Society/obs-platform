# Accessibility review (backlog Q-1)

Reviewed on 2026-12-08, on `develop` at `a005fef` with this pass's fixes, by session oc-wisp-jr2sdib
(bead op-hxs). The scope asks for reasonable efforts toward WCAG 2.1 AA (`docs/spec/scope.md`).
axe-core checks what a program can, and the tests now run it on every key page. The rest was checked
by hand, as the backlog asks: keyboard, screen-reader spot checks, zoom and contrast. Findings are in
the [last table](#findings-and-where-they-went); [Repeating the checks](#repeating-the-checks) says
how to run them again.

## What was checked

Every page that a visitor, a member or an administrator can open today, at the two widths the e2e
tests use: a computer (1280 px) and a phone (390 px, iPhone 13). The pages used the e2e stand-in
content and the local stack's fixture members.

- **Visitors:**
  - the home page;
  - events: month and list views, an open event and a members-only one;
  - the blog: the list, an open post and a members-only one;
  - Sponsors, Donate, Join and its thank-you page, and Sign in;
  - classifieds and a listing;
  - each page template: standard, spotlight, members-only and the venue directory;
  - Contact, the privacy policy and the terms of use;
  - About & Volunteer, and the not-found page, for a page that doesn't exist and for an address no
    route answers.
- **Members:**
  - My Account, with its email, password, listings and new-listing pages;
  - posts locked for another level, or for renewal;
  - a Band member's gig submission (the level is Artist now);
  - a venue director's account, with their venue's card, and the form to add an event there;
  - a lapsed member's account.
- **Administrators:** Members, a member's record, Payment review, Roles, Monthly digest, Members-only
  files and the Classifieds queue.
- **States:** the phone menu open, the classifieds' Post a listing dialog, a wrong password, and
  empty submits on Sign in and on the volunteer form.

Since then the tests also open what the board's changes added (decision
[0041](decisions/0041-board-prelaunch-feedback.md)): the Artist Directory, an artist's form for their
listing, Member Connect as a visitor and as a member, and the admin's Artist Directory. The blog and
the digest are hidden at launch, so their pages are tested on a second build that shows them.

**Not checked:**
- the Content Studio, which is Sanity's own interface;
- `/design-preview`, which was removed before launch (op-ise.13);
- `/dev`.

## Automated checks: axe-core

`e2e/accessibility.spec.ts` runs axe-core 4.14.1, through `@axe-core/playwright`, on 44 states on a
computer and 45 on a phone, once each page's streamed parts are in (the Donate page, P-6, and P-7's
pages made it 44 and 45).
- A test fails on any violation of a WCAG 2.0 or 2.1 level A or AA rule.
- It also fails on a serious or critical violation of axe's best practices.
- Other best-practice findings are listed in the test report as annotations.

Before these tests were written, a wider run found no violations. It covered 97 states, with rules
up to WCAG 2.2 AA plus best practices.

What axe left for a person to decide ("needs review") was checked by hand:

- **Text over photos, gradients and blurred stand-ins (25 states):** axe can't compute this
  contrast. It was measured (see [Contrast](#contrast)).
- **Frames (6 states):**
  - The video players belong to their providers (YouTube, Vimeo, Bandcamp), and each frame has a
    title.
  - The Donate page's donation form (P-6) is Zeffy's, in a frame titled "Donation form on Zeffy".
    What's inside it, labels and focus styles included, is Zeffy's too. While focus is inside the
    frame, Chromium matches neither `:focus` on it nor `:focus-within` on the card around it, so
    the page's styles can't outline it, and showing those stops is up to Zeffy. A person tries the
    real form with the keyboard in a real browser: Zeffy's bot check keeps the factory's headless
    browser out of it.
  - Monthly digest's preview shows the newsletter email as it is sent. It is a sandboxed frame, so
    axe can't run inside it.
- **The calendar's ‹ and › links (4 states):** axe asks whether each link's name ("Previous month,
  November 2026") includes its visible label. Their visible label is an arrow, not words, so WCAG
  2.5.3 (Label in Name) doesn't apply.

## Keyboard

A script tabbed through every page above at both widths and recorded each stop (WCAG 2.1.1, 2.1.2,
2.4.1, 2.4.3 and 2.4.7).

- **Order:** every control is reached, in reading order.
- **No traps:**
  - Date and time fields take four stops each.
  - Monthly digest's preview takes nine.
  - Focus then moves on.
- **Focus outline:** every stop has one (`:focus-visible`), and nothing covers it. A card that is a
  link draws the outline around the whole card. The script read each stop's styles, not its pixels,
  so it missed three places where the outline was cut off: the blog's cards (finding A11), the
  tables on pages (finding A12) and the header's logo (finding A13).
- **Skip link:** it is the first stop and moves focus past the menus to the page's main content.
  The admin screens had none (finding A4); they have it now.
- **Dialogs:** the classifieds' Post a listing dialog keeps focus inside, closes with Escape, and
  returns focus to the link that opened it. Removing a members-only file asks first, in the
  browser's own confirmation.
- **Phone menu:** it opens from the keyboard and closes with Escape.
- **Hover:** nothing appears on hover alone (1.4.13).

## Screen readers

No screen reader runs on the build server. The spot checks read Chromium's accessibility tree, which
is what screen readers are given (1.3.1, 2.4.2, 2.4.6, 3.3.1, 3.3.2, 4.1.2 and 4.1.3).

- **Structure:**
  - Every page has its landmarks: header, navigation, main content and footer.
  - Every page has one level-1 heading, and the headings go down in order.
  - Regions are named where a page has more than one.
- **Page titles:** each names the page and the site.
  - The 404 page's is "Page not found · Ozark Blues Society" (P-7).
  - A member's admin record is titled "Member · Ozark Blues Society", which is enough to say what
    the page is.
- **Forms:**
  - Every field has a label, and required fields say so.
  - Hints and error messages are tied to their fields, and errors are read out: an alert, or focus
    moves to the field.
  - Name, email and phone fields say what they hold (`autocomplete`, 1.3.5).
  - The fields that catch scripts are hidden from screen readers and the keyboard.
- **Status messages:** sent, saved and the calendar's count of dates are read out from status
  regions without moving focus (4.1.3).
- **Members-only content:** the lock says why it is locked and what to do. A locked post's card in
  the blog list told every viewer to sign in or join, even a signed-in member whose level doesn't
  include the post or whose membership had ended (finding A1). It now says what the post's own page
  says.
- **Images:**
  - Photos carry alt text, which the Studio requires (`docs/volunteer-guide/content-studio.md`).
  - Decorative images and icons are hidden from screen readers.
  - The emails set their language, and a test requires alt text on every image in them
    (`emails/templates.test.ts`).
- **Language:** the page language is English (`lang="en"`, 3.1.1).

## Zoom, reflow and text spacing

- **Page zoom (1.4.4 and 1.4.10):** in a window 320 px wide, as at 400 % zoom on a computer, every
  page reflows.
  - The content becomes one column with no sideways scrolling.
  - The admin tables are the exception: they scroll inside their own box, which WCAG allows for
    data tables.
- **Text spacing (1.4.12):** no text is lost with line height 1.5, paragraph spacing 2, letter
  spacing 0.12 and word spacing 0.16.
  - Two kinds of text are shortened by design at any spacing: listing summaries in the classifieds
    (three lines) and event names in the month grid.
  - The full text is one link away, on the listing or the event. An event's link still has its
    full name.
- **Twice the text size, beyond WCAG:** page zoom meets 1.4.4, but some people set the browser's
  text size instead. That enlarges the text without narrowing the page. At twice the text size on a
  phone:
  - My Account, the home page's hero, the sponsor spotlight and the admin member search ran past the
    screen's edge or were cut off (findings A3 and A5). They now fit, and the tests check them.
  - The events calendar scrolled sideways (96 px), and so did Join (3 px) (finding A6). Since
    op-3ad.11, the calendar puts the month's name above its arrows at that size and shows each
    weekday's first letter, an event's details move under its date, and a word too long for a
    page's title breaks. Both pages fit, and the tests check them.
  - Once Site settings hold the Society's email address, the footer shows it on every page, and it
    ran past the screen's edge (finding A9): at twice the text size from about 30 characters, and
    at the normal size from about 45 in a window 320 px wide. On a computer, a long one ran into
    the footer's next column. Since op-3ad.21 the address breaks onto a new line where it must,
    like the Contact page's copy. The fixtures' Site settings have no contact details, so a test
    opens a preview, whose draft has a 57-character address, and checks it at both text sizes.
  - The check counts text that screen readers skip but people see, such as the calendar's weekday
    names and the Join page's "/year".

## Contrast

- **Colour pairs:** `docs/design/tokens.md` lists every text, border and focus-outline pair with its
  ratio, and `lib/design/tokens.test.ts` holds each pair to AA (1.4.3 and 1.4.11).
- **Text over photos and gradients:** a pair can't cover this, so it was measured on the rendered
  pages.
  - **Method:** for each line of text, the background behind it was sampled with the text hidden,
    over the fixture photos and over a pure white photo, the worst case.
  - **Results:** 292 measurements, all at least 4.5:1. The lowest were:
    - the home hero's eyebrow: 5.22:1;
    - the members-only lock's text and the blog cards' dates: 5.76:1;
    - the hero buttons: 6.68:1;
    - the page header: 9.18:1.
- **The new look** ([decision 0042](decisions/0042-new-look.md), January 2027) changed every color,
  so the text was measured again the same way, over pure white photos: 8,031 pieces of text on 72
  pages at 1440 and 390 px, the blog's included, as seven kinds of viewer. All have at least 5:1. The
  lowest are the home hero's eyebrow on a phone (5.05:1) and the neutral tags (6.00:1). The results
  above are from the look before it. `e2e/home.spec.ts` measures the home hero's words over a white
  photo on every run, at eight widths, and fails under 4.5:1. Nothing else has text right on a photo
  except a hero block, which a page's editor can add.
- **Forced colours (Windows contrast themes):** the site's rules for them are checked by the e2e
  tests (Sign in, Roles and the header's logo). The tests' browser has a plain light theme and a
  plain dark one, not Windows' own, so the pages weren't seen in a real one (see
  [Limitations](#limitations)).

## Motion and the rest

- **Motion:** nothing moves, blinks or flashes, apart from a menu chevron that turns (2.2.2, 2.3.1).
- **Orientation and pinch-zoom:** neither is locked (1.3.4; axe checks the viewport).

## Findings and where they went

| # | Finding | Severity | Where it went |
| --- | --- | --- | --- |
| A1 | A locked post's card told members who can't read it to "sign in or join", whatever the reason | Low | Fixed here (from the P-3 review, op-bas.4) |
| A2 | `/blog?page=7` with one page of posts was titled "Page 7" while showing page 1 | Low (2.4.2) | Fixed here (from op-bas.4) |
| A3 | My Account scrolled sideways on a phone when a perk held a long unbroken word | Low (1.4.10) | Fixed here (from op-ew5.19); tested with a long address |
| A4 | No skip link on the admin screens: the admin menu's seven links on every screen | Low (2.4.1 was met by landmarks) | Fixed here |
| A5 | At twice the text size on a phone: the home hero, the sponsor spotlight and the admin member search ran past the edge or were cut off | Beyond WCAG | Fixed here; tested |
| A6 | At twice the text size on a phone: the events calendar (96 px) and Join (3 px) scrolled sideways | Beyond WCAG | Fixed in op-3ad.11; tested |
| A7 | No real screen reader or Windows contrast theme on the build server | n/a | Spot check at the launch rehearsal (runbook, op-rla) |
| A8 | The 404 page is Next.js's default | Low | Fixed in P-7: the site's own, in its header and footer; tested |
| A9 | The footer's email address ran past a phone's edge on every page: from about 30 characters at twice the text size (87 px), and from about 45 at the normal size in a 320 px window (25 px) | Low (1.4.10); beyond WCAG at twice the text size | Fixed in op-3ad.21 (from the P-7 review, op-bas.19); tested in a preview with a 57-character address |
| A10 | At twice the text size on a phone, in a wide fallback font: Submit a gig scrolled sideways (1 px), because the browser's date field widened its column | Beyond WCAG | Fixed in V-4 (op-zn0r4.4), whose Add an event form is the same form; both tested |
| A11 | The blog's cards, on `/blog` and the home page, cut off their own focus outline: tabbing to one showed nothing | Medium (2.4.7), once the blog shows again | Fixed in op-3ad.30; tested with photos of each card, with and without the focus |
| A12 | The tables on pages, the venue directory included, had their focus outline cut off by the card around them: tabbing to one showed nothing | Medium (2.4.7) | Fixed in op-3ad.31; tested with photos of a page's table and of the directory, with and without the focus |
| A13 | The header's logo showed only the left and right sides of its focus outline, on every page: its link is as high as the header, so the top of the page cut the outline off and the content below covered it | Low (2.4.7 was met by the two sides) | Fixed in op-3ad.40; tested with photos on the home page and on Events, with and without the focus |
| A14 | In a light Windows contrast theme, the header's logo didn't show, on every page: the theme's background replaced the header's color, and the logo is a white picture | Beyond WCAG | Fixed in op-3ad.42; tested with photos in a light and in a dark theme |

## Repeating the checks

- **Automated:** `pnpm test:e2e` runs axe and the text-size checks (`e2e/accessibility.spec.ts`) at
  both widths. A new page goes in one of its lists.
- **Keyboard:** from the address bar, press Tab through the page. The skip link comes first, every
  stop is visible, and nothing traps focus. In a test, `expectFocusOutline`
  (`e2e/support/focus-outline.ts`) checks that a stop's outline shows on all four sides.
- **Screen reader:** use VoiceOver (Safari on a Mac or iPhone) or NVDA (Windows, free). Read the
  headings and landmarks lists, and submit a form empty.
- **Zoom:**
  - browser zoom at 200 %;
  - a window 320 px wide;
  - Chrome's font size at "Very large", or Firefox's Zoom Text Only.
- **Contrast:**
  - a new colour pair goes in `docs/design/tokens.md` and its test;
  - for a new hero photo, check the hero's text over the photo's brightest part;
  - for a contrast theme, use Chrome's developer tools: Rendering, "Emulate CSS media feature
    forced-colors", with a light and then a dark colour scheme. A picture keeps its own colours
    there, but the colour behind it goes.

## Limitations

- **Screen readers:** the accessibility tree is what screen readers are given, but each reads it
  its own way. A person should spot-check the site with VoiceOver and NVDA at the launch rehearsal,
  with a Windows contrast theme on: the home page, an event, Sign in, My Account and the volunteer
  form. This is on the launch runbook (op-rla).
- **Automated tests:** axe and the tests here catch most problems, but not all. The content editors
  write matters as much as the code: headings in order, links that say where they go, and alt text
  that says what a photo shows. The volunteer guide asks for these
  (`docs/volunteer-guide/content-studio.md`, "Pages everyone can use").
