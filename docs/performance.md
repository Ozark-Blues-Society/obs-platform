# Performance pass (backlog Q-2)

Measured on 2026-12-08 by session oc-wisp-6vvlrd6 (bead op-dh2). Q-2 asks for a Lighthouse
performance score of at least 90 on a phone for the home page, the events calendar and the blog.
Before this pass, each of the three scored in the 90s in some runs and in the 70s in others; now
each scores 95 to 100 in every run. [Results](#results) has the numbers,
[What changed](#what-changed-and-why) the two fixes, [Late fonts](#late-fonts-moved-the-page-on-a-phone)
a third one found afterwards, and [At launch](#at-launch) the check that remains.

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

Found in this pass's review and fixed afterwards (bead op-3ad.15, 2026-12-08).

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

- `e2e/late-fonts.spec.ts` checks it on every run: it holds the font files back until the page has
  shown, then fails if the home page, the events calendar or the blog moved by 0.1 or more, at
  390 px and at 412 px. Before the fix it failed for the events calendar at 390 px and the home
  page at 412 px.
- Lighthouse's phone scores with the fix, 3 runs each ([the method](#repeating-the-runs)): home
  96, 96, 96; events calendar 99, 100, 99; blog 98, 97, 97, with no layout shift in any run. The
  medians are the pass's own: 96, 99 and 97.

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

Once the Society's content is in, measure the production home page, events calendar and blog
with PageSpeed Insights (Mobile) or Lighthouse, and record the scores with the launch checks (Q-5):
`pnpm dlx lighthouse@13.7.0 <address> --only-categories=performance`. The develop deploy has no
content yet, so its scores would say little.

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
   than those of an iPhone's fallback (Arial, resized).
