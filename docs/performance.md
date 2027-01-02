# Performance pass (backlog Q-2)

Measured on 2026-12-08 by session oc-wisp-6vvlrd6 (bead op-dh2). Q-2 asks for a Lighthouse
performance score of at least 90 on a phone for the home page, the events calendar and the blog.
Before this pass, each of the three scored in the 90s in some runs and in the 70s in others; now
each scores 95 to 100 in every run. [Results](#results) has the numbers,
[What changed](#what-changed-and-why) the two fixes, [Late fonts](#late-fonts-moved-the-page-on-a-phone)
a third one found afterwards, and [At launch](#at-launch) the checks that remain.

## Results

Lighthouse 13.7.0 with its default phone settings (a 412 × 823 screen, simulated slow 4G: 150 ms
round trips and 1.6 Mbit/s, the processor slowed four times), performance only, against
`next start` on the factory server with the e2e content ([Repeating the runs](#repeating-the-runs)).
Before: `develop` at `02dffb2`. After: this pass, on `develop` at `0daa172`.

| Page | Before: score per run | After: score per run | After, medians: FCP · LCP · TBT · CLS |
| --- | --- | --- | --- |
| Home, `/` | 95, 76, 97 | 96, 96, 95, 97, 96 | 0.9 s · 2.7 s · 61 ms · 0 |
| Events calendar, `/events` | 99, 80, 79 | 99, 99, 99, 100, 100 | 0.9 s · 0.9 s · 105 ms · 0 |
| Blog, `/blog` | 97, 76, 75 | 97, 96, 97, 97, 97 | 0.9 s · 2.6 s · 56 ms · 0 |

Every run under 90 before had the same layout shift, 0.471; the runs without it scored 95 to 99.
With Lighthouse's desktop settings, all three pages scored 100 in every run (3 runs each), with a
layout shift of 0.001 at most.

**With the new look** ([decision 0042](decisions/0042-new-look.md), January 2027), the home page
scored 94, 97 and 98 on a phone, and the events calendar 100 three times. The look before it, measured
in the same minutes, scored 94 to 99 and 99. The home page's photo was the Society's own stage photo.
These runs stopped waiting for the live-content connection after 8 seconds instead of 45. The blog
wasn't measured again.

## What changed, and why

### The footer jumped when the content arrived

Pages whose content is read when a visitor asks for them (home, events, blog, posts, event pages,
classifieds and the Studio's pages) come in two parts: first the header, the layout and a
placeholder ("Loading…") where the content goes, then the content, streamed into its place. When a
page is short, the footer sits at the bottom of the screen, so with a one-line placeholder the
footer was in view, and the arriving content pushed it down and out of sight. On a phone that is a
layout shift of 0.47 (the footer is 388 px tall), and layout shift weighs a quarter of the score:
about 20 points.

Lighthouse caught it only in some runs. Chromium leaves out of the score a shift that comes within
half a second of the window changing size, and Lighthouse's phone emulation changes it just after
the page starts loading. When the server answered quickly (content cached), the shift came early and
counted; when it took longer, as when a real server waits for Sanity, the shift came later and was
left out. A visitor's phone doesn't change size, so for visitors it always counts.

The fix: `PageLoading` (`components/layout/page-loading.tsx`) is now every one of those pages'
placeholder, and while it's on the page the footer is hidden and out of the page's flow
(`app/globals.css`). The footer appears with the content, below it, so nothing on screen moves,
whether the content is longer or shorter than the screen. A first try, a placeholder as tall as the
screen, kept the footer out of sight, but then content shorter than the screen (a short page, an
empty list, a "can't be shown right now" message) brought the footer up into view: a shift of 0.14
on a desktop screen.

- The footer is hidden (`visibility: hidden`), not removed (`display: none`), so its text is still
  laid out and its fonts load at once. On the home page its heading is the only serif text until
  the content arrives; removed, the hero's headline would wait for its font.
- With JavaScript off, the content never takes the placeholder's place (that was already so: those
  pages show only "Loading…"), and now the footer stays hidden too.
- Browsers without CSS `:has()` (Chrome before 105, Safari before 15.4, Firefox before 121) show
  the footer early, as before.
- `e2e/layout.spec.ts` checks it in a browser: the footer is hidden while the placeholder shows, and
  visible once the content is in, after a page loads and after a move from another page.

### The page's main photo loads first

The largest paint is the hero photo on the home page and the first post's photo on the blog. On the
events calendar it is text. Lighthouse asked for those photos to be found and fetched first:

- A photo `SanityImage` preloads (the home page's hero) is now also fetched at high priority.
- The blog's first card preloads its photo; it was loaded lazily, so it was asked for late.

The largest paint is still about 2.5 to 2.9 s on those two pages, mostly time on the simulated slow
connection, where the photo (47 KB on the home page) loads alongside the page's scripts. It costs
them about 4 points.

### Looked at, not changed

- JavaScript: about 200 KB compressed, in 14 files. React DOM is the largest (64 KB, 37% of it
  unused on a first visit, Lighthouse says); live content (about 44 KB) loads after the page. Total
  blocking time was 50 to 150 ms, so there's little to win.
- Inlining the CSS (`experimental.inlineCss`): experimental, and it repeats the CSS in each page's
  data.
- Smaller photos (a lower `quality`): the hero would be about a quarter smaller, but the approved
  design's photos would look worse for a point or two.

## Late fonts moved the page on a phone

Found in this pass's review and fixed afterwards (bead op-3ad.15, 2026-12-08). The fonts then were
Inter for the text and DM Serif Display for the headings. Since the new look ([decision
0042](decisions/0042-new-look.md)) they're Figtree and Besley, loaded the same way, and the tests
below check them.

On a slow first visit a page can show before its web fonts arrive. Until they do, the browser shows
the text in a fallback font, and it used to swap Inter in when Inter came. Inter's letters are
wider than many fallback fonts', so lines re-wrapped and everything below them moved. With the
fonts held back until the page had shown, the events calendar moved by 0.276 on a 390 px phone
(iPhones 12 to 16: its category buttons re-wrapped), and the home page by 0.117 at 412 px (the
hero's second button dropped to a line of its own). Core Web Vitals calls 0.1 or less good.
Lighthouse can't see it: it loads the page at full speed and works out the slow-connection timings
afterwards, so the fonts are always there before the first paint.

How far a page moves depends on the fallback font. Where a device has Arial (iPhones, Macs,
Windows), next/font's fallback is Arial resized to match Inter, and the swap moved these pages by
0.02 at most (measured with Liberation Sans, which has Arial's letter widths). Where it doesn't
(Android phones, and this server), the fallback is the device's own font at its own size. The
numbers above are this server's.

The fix: Inter now loads with `display: "optional"` (`app/layout.tsx`). If it hasn't arrived when
the page first shows, the page keeps the fallback font until the next full page load, and moving
between pages inside the site keeps it too. The browser still downloads Inter, so the next visit
has it at once. On a fast connection, and on any later visit, the pages look as before:
full-page screenshots of seven pages, on a phone and on a computer, came out byte-for-byte the
same. DM Serif Display, the headings' font, still swaps in when it arrives. Headings are short,
and its swap moved these pages by 0.002 at most.

| Fonts held back 2.5 s | 390 px: before → after | 412 px: before → after |
| --- | --- | --- |
| Home, `/` | 0.002 → 0.002 | 0.117 → 0.001 |
| Events calendar, `/events` | 0.276 → 0.001 | 0.002 → 0.001 |
| Blog, `/blog` | 0.026 → 0.001 | 0.013 → 0.000 |

With Lighthouse's slow connection applied for real instead (150 ms round trips, 1.6 Mbit/s, the
processor slowed four times), the fonts also came after the first paint: 0.275 and 0.115 before,
0.001 or less after.

Because a page can now keep its fallback font for a whole visit, it has to fit in that font too,
and on many devices the fallback is wider than Inter. CI found a page that didn't. On GitHub's
Ubuntu runner, which has no Arial, the fallback is DejaVu Sans, and at twice the text size the
membership card on My Account was wider than a phone: the page scrolled sideways and "December 7,
2027" was cut off. Side by side, the card's labels and values were wider than the card even in
Inter, but there they only ran into its padding. Now, when the card is narrower than 12rem (on a
phone, from about one and a half times the text size), each label sits above its value. At the
normal text size nothing changes: screenshots of My Account for three members, on a phone and on a
computer, came out byte-for-byte the same. With the fonts blocked and DejaVu Sans as the fallback,
every page in the accessibility check's twice-the-text-size list fits.

That page had the fallback font on CI because its response didn't preload the font files. Next.js
sent the preloads in a `Link` header, and the browser waits briefly for a preloaded `optional`
font before the first paint, so Inter makes it. But `next start` rebuilds a page in the background
once its build is a minute old, and pages rebuilt at the same moment could come out without the
header: one page per run on this server (`/account` in one, `/account/password` in the next), and
7 of the 9 pages the failing test opened on CI. Such a page had no font preload at all (its HTML
had none either), so even on a fast connection a first visit kept the fallback font. Now
`next.config.ts` sets `reactMaxHeadersLength: 0`: React writes the preloads into each page's
`<head>`, which is stored with the page, and sends no `Link` header. After a full e2e run, with
pages rebuilt together, every stored page still preloaded the fonts. On Netlify the server
function rebuilds a page once its stored copy is 15 minutes old. On the develop deploy, all 36
page addresses were asked for at the same moment once the 29 on that clock had gone stale, so
those were rebuilt together, and every answer after that still preloaded both font files from the
page's `<head>` (bead op-3ad.17; the other 7, the admin screens, are built once per deploy). A
content change rebuilds a page sooner; the develop deploy has no content to change, so that check
waits for [launch](#at-launch).

- `e2e/late-fonts.spec.ts` checks it on every run: it holds the font files back until the page has
  shown, then fails if the body text changed font when they came, or if the home page, the events
  calendar or the blog moved by 0.1 or more, at 390 px and at 412 px. The font check matters on CI:
  with DejaVu Sans as the fallback, the old swap hardly moved these pages, but the text still
  changed font. With Inter back on swap, the font check failed all six, with DejaVu Sans and with
  this server's fallback. The shift check alone failed develop's build only here, for the events
  calendar at 390 px and the home page at 412 px.
- It also checks that on a normal load, with the browser's cache off as in every e2e test, the text
  is in Figtree: on the home page, the events calendar, the blog, the sign-in page and My Account.
- `e2e/accessibility.spec.ts` checks its twice-the-text-size pages a second time with the web fonts
  blocked, in the fallback font. With DejaVu Sans as the fallback, as on CI, that failed for My
  Account before the card's fix. On this server the fallback is narrower, so it catches less here.
- Lighthouse's phone scores with the fix, the preloads in the page's head included, 3 runs each
  ([the method](#repeating-the-runs)): home 96, 96, 97; events calendar 100, 100, 100; blog 98, 98,
  98, with no layout shift in any run. The medians, 96, 100 and 98, are at or above the pass's own
  (96, 99 and 97).

## Published changes

How long the site can show an old copy after an editor publishes, and why there are two limits
(op-3ad.45, December 30, 2026). Before, only an open page told the site to drop what had changed. A
sponsor, menu, footer, setting, board member, perk or venue changed while nobody had the site open
stayed old until the next deploy, or until it was published again with a page open.

| What | How long the old version can show |
| --- | --- |
| Everything read as a page is made for a visitor: pages, posts, events, sponsors, the board list, settings, member perks and the venue directory | a minute |
| The menus, the footer and the Contact page's details | usually 15 minutes, and half an hour at most on a page people keep opening. The next visit after that still gets the old version once |

The menus and footer are in the ready-made part of every page. When that part is 15 minutes old, the
next visit still gets it, and the server makes it again. Two things can make old menus last longer:

- A page can be made again from menus the server read up to 15 minutes before. That's the half hour.
- A page is made again only when somebody opens it, so its first visitor can get the old menus up to
  an hour and a quarter after the change. When the stored copy is over an hour old, that visit waits
  for a new one instead: 10 seconds, without menus, if Sanity doesn't answer at all.

Making pages again uses the free Netlify plan's 300 credits a month, which every site on the account
shares. When they run out, all of them stop. A production deploy uses 15. A visit also makes the
pages again that its links fetch in advance: on the home page, 14 on a computer and 5 to 11 on a
phone. That's Netlify's CDN, which asks for a new copy in the background. `next start` makes a page
again for a link only when its copy is over an hour old, so a count there comes out lower.

| Visits a day | Menus every 15 minutes | Menus every minute |
| --- | --- | --- |
| 30 | about 9 credits a month | about 9 |
| 100 | about 16 | about 29 |
| 300 | about 16 | about 87 |
| 1,000 | about 16 | about 244 |
| Every page asked for all day long (40 pages) | about 74 | about 1,100 |

This is an estimate, not a measurement on Netlify. It assumes 15 pages made again per visit, visits
spread over 14 hours, and 0.23 seconds per page at Netlify's standard 1 GB of memory. That's the
19 ms of processor time each took here, times 12: how much longer a page takes on Netlify than here.
Netlify's price is 10 credits per GB-hour (its
[pricing page](https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/how-credits-work/),
read on December 30, 2026).

Everything else is read as part of a visit that runs anyway. A minute there costs about 3 credits for
10,000 page views, even if every one of them waited a tenth of a second for Sanity.

## What the lab numbers leave out

- **The server.** Here `next start` answers from a warm cache. On Netlify the first part of these
  pages comes from a server function on every visit (◐ in the build output), so its response time,
  and any cold start, adds to every timing.
- **The content.** The e2e fixtures stand in for the Society's: real photos from `public/images/`,
  sized the way Sanity's image service would. The real home page may have a heavier photo.
- **The live-content connection.** It stays open, so Lighthouse warns "The page loaded too slowly
  to finish within the time limit" after 45 s. The scores are still complete.
- **PageSpeed Insights** runs on slower machines than this server, so total blocking time comes out
  higher there.
- **Fonts that arrive late.** Lighthouse never delays the fonts past the first paint, so its score
  can't show what a late font does. [Late fonts](#late-fonts-moved-the-page-on-a-phone) measures
  that separately.

## At launch

Once the Society's content is in, measure the production home page and events calendar (and the blog,
once it's shown: it's hidden at launch, decision 0041) with PageSpeed Insights (Mobile) or Lighthouse, and record the scores with the launch checks (Q-5,
the [launch runbook](launch/launch-runbook.md)'s smoke tests):
`pnpm dlx lighthouse@13.7.0 <address> --only-categories=performance`. The develop deploy has no
content yet, so its scores would say little.

After the first content change in production, open the changed page's source (`view-source:`,
not the element inspector, which also lists preloads the page's scripts add after it loads) and
check that its `<head>` still has the two font preloads (`as="font"`).

## Repeating the runs

1. Start the e2e stand-ins (`e2e/support/sanity-stand-in.mts` and `mailerlite-stand-in.mts`, with
   the ports and `E2E_CLOCK_ANCHOR` that `playwright.config.ts` gives them), then
   `pnpm build` and `next start` with the stand-in values (`e2e/support/` and the CI "Build" step).
2. Serve the photos: the fixtures' photos come from `cdn.sanity.io`, which has none of them. A small
   HTTPS server on this machine answers those addresses with a photo from `public/images/`, resized
   to the width asked for (WebP, quality 75), and Chrome is pointed at it with
   `--host-resolver-rules="MAP cdn.sanity.io:443 127.0.0.1:<port>" --ignore-certificate-errors`.
   Without it the photos fail, the largest paint is text, and the scores look better than they are.
3. Run `pnpm dlx lighthouse@13.7.0 http://127.0.0.1:<port>/ --only-categories=performance` five
   times per page (Playwright's Chromium as `CHROME_PATH`, `--headless=new`) and take the median.
4. To see a layout shift itself, add `--save-assets`: the trace's `LayoutShift` events list what
   moved, and `had_recent_input` marks the ones the score leaves out.
5. Lighthouse can't show what a late font does (see [Late fonts](#late-fonts-moved-the-page-on-a-phone)).
   For that, hold the `.woff2` requests back in Playwright until the page has shown (`page.route`)
   and add up the page's `layout-shift` entries, as `e2e/late-fonts.spec.ts` does. On this server
   `local(Arial)` finds nothing, so the fallback is WenQuanYi Zen Hei, whose letters are narrower
   than those of an iPhone's fallback (Arial, resized). To see CI's fallback, DejaVu Sans, give it
   to the browser alone: `apt-get download fonts-dejavu-core`, unpack it with `dpkg-deb -x`, and
   point `FONTCONFIG_FILE` at a fonts.conf that includes `/etc/fonts/fonts.conf` and adds the
   unpacked folder as a `<dir>`. The machine's own fonts stay as they are.
