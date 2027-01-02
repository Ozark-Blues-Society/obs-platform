# Design tokens

Backlog D-1. The tokens live in [`app/globals.css`](../../app/globals.css) as a Tailwind `@theme`,
so each one is both a utility class (`bg-canvas`, `text-muted`, `rounded-card`) and a CSS variable
(`var(--color-canvas)`).

**The look is the board's choice of January 2027** ([decision 0042](../decisions/0042-new-look.md)):
night blue pages, lighter blue and plum panels and bands, white headings and one gold. Every surface
is a flat color: no glow, shadow or drawing. The only pictures are the Society's own photos, in their
own colors, and the only fades are the page's blue over the home page's photo and a hero block's, which
keep the words on them readable. The layouts, the spacing and the tokens' names still come from the
approved concept, [`prototype.html`](prototype.html). Its colors and fonts are history.

**The logo is the Society's** ([decision 0014](../decisions/0014-brand-assets-from-current-site.md))
and didn't change with the look. Token names say what a color is for, not what it looks like, so a
brand change is a change of values, not names. See [Changing the brand](#changing-the-brand).

- Pages and components use tokens only: no hex values, `rgb()` or Tailwind palette classes such as
  `text-neutral-700` outside `app/globals.css`. Tailwind's default palette is switched off, and
  `lib/design/no-hard-coded-colors.test.ts` fails on hard-coded colors. A new color goes into
  `app/globals.css` and the tables below.
- **One gold**, `accent`. `accent-light`, `accent-dark` and `society` (events the Society posted)
  take its value, and `accent-soft` takes `deep`'s, so they aren't in the tables.
  `text-color-primary` is what `text-primary` gives, because `primary` is a plum too dark for text.
- **Dark throughout:** no `dark:` variants. `color-scheme: dark` makes the browser's own parts dark
  too, such as scrollbars and date pickers. `app/globals.css` draws the checkboxes and radio buttons,
  and `SelectField` its arrow, since a browser's dark ones can be a gray that looks brown on the
  blue. In a contrast theme the browser draws its own.
- **The Studio isn't in this look.** It loads the same stylesheet, so `app/globals.css` leaves out any
  page with `#sanity` on it where that matters, and keeps dark text and blue links there
  (`e2e/studio.spec.ts`).

## Colors

| Token | Value | Use for |
| --- | --- | --- |
| `primary-dark` | `#111743` | Night blue: header, hero, toast; text on `accent`, `member`, `success` and `white`; the focus outline's inner ring |
| `primary` | `#481a5b` | Plum: page header, membership and sponsor bands |
| `primary-light` | `#6b3183` | Lighter plum: some plain photo stand-ins |
| `primary-soft` | `#313b78` | Default tags |
| `text-color-primary` | `#dde3fb` | `primary` as text: default tags |
| `accent` | `#f3c443` | The one gold: main buttons, eyebrows, dates and calendar chips of the Society's events, its mark |
| `member` | `#c9a6f5` | Lilac: dates and calendar chips of members' events, and their mark |
| `success` | `#7fdcb0` | "Active", "Published", "Live"; approve |
| `success-soft` | `#123b4b` | Success tags and messages |
| `danger` | `#ffa9b0` | "Lapsed", reject, errors |
| `danger-soft` | `#4f1a40` | "Lapsed" tags, error alerts |
| `canvas` | `#111743` | Page background: the same night blue as `primary-dark`, so the home photo fades into it |
| `surface` | `#1f2962` | Cards and panels |
| `band` | `#181f51` | A section's band, between the page and its cards |
| `deep` | `#0c1135` | The deepest blue: footer, form fields, behind gold text on a tag |
| `white` | `#ffffff` | Headings, text on dark, outlines of buttons; selected pills, today's date; behind sponsors' logos |
| `ink` | `#eef1fc` | Text |
| `link` | `#c9d4ff` | Links, underlined |
| `muted` | `#b5bfe3` | Secondary text |
| `muted-soft` | `#2c3777` | Neutral tags |
| `muted-on-dark` | `#ced6f3` | Secondary text on dark bands |
| `line` | `#37427e` | Dividers and card borders, which are decorative |
| `line-strong` | `#8f9ace` | Form field and pill borders |
| `focus` | `#ffffff` | The outer ring of the keyboard focus outline |

Semi-transparent colors are tokens with Tailwind's opacity modifier: modal backdrop
`bg-primary-dark/55`, a menu link under the pointer `bg-white/8`, a button's `bg-white/10`,
members-only lock overlay `bg-canvas/50`, the thin lines in the header's menus and the footer
`border-white/15`.

## Contrast (WCAG 2.1 AA)

AA asks for 4.5:1 for text, and 3:1 for large text (24px, or 19px bold) and for what identifies a
control or its state, such as form field borders and focus outlines (WCAG 1.4.3 and 1.4.11). Every
text pair here is held to 4.5:1, headings included. `lib/design/tokens.test.ts` recomputes each
ratio from `app/globals.css`, and fails when one is under its minimum or differs from this table.
A pair the site uses belongs here.

| Text or element | Background | Where | Ratio | AA needs |
| --- | --- | --- | --- | --- |
| `white` | `canvas` | Headings on the page | 17.11:1 | 4.5:1 |
| `ink` | `canvas` | Text on the page | 15.17:1 | 4.5:1 |
| `muted` | `canvas` | Secondary text on the page | 9.39:1 | 4.5:1 |
| `link` | `canvas` | Links on the page | 11.69:1 | 4.5:1 |
| `accent` | `canvas` | Eyebrows on the page | 10.42:1 | 4.5:1 |
| `white` | `surface` | Headings on cards | 13.53:1 | 4.5:1 |
| `ink` | `surface` | Text on cards | 12.00:1 | 4.5:1 |
| `muted` | `surface` | Secondary text on cards | 7.43:1 | 4.5:1 |
| `link` | `surface` | Links on cards | 9.24:1 | 4.5:1 |
| `accent` | `surface` | Eyebrows on cards | 8.24:1 | 4.5:1 |
| `white` | `band` | Headings on a section's band | 15.51:1 | 4.5:1 |
| `ink` | `band` | Text on a section's band | 13.76:1 | 4.5:1 |
| `muted` | `band` | Secondary text on a section's band | 8.51:1 | 4.5:1 |
| `link` | `band` | Links on a section's band | 10.60:1 | 4.5:1 |
| `accent` | `band` | Eyebrows on a section's band | 9.45:1 | 4.5:1 |
| `muted-on-dark` | `canvas` | Event details on the page | 11.84:1 | 4.5:1 |
| `danger` | `canvas` | Error messages on the page | 9.41:1 | 4.5:1 |
| `success` | `canvas` | Success messages on the page | 10.40:1 | 4.5:1 |
| `muted-on-dark` | `surface` | Event details on cards | 9.37:1 | 4.5:1 |
| `danger` | `surface` | Error messages on cards | 7.45:1 | 4.5:1 |
| `success` | `surface` | Success messages on cards | 8.23:1 | 4.5:1 |
| `ink` | `deep` | Text in form fields | 16.23:1 | 4.5:1 |
| `muted` | `deep` | Placeholder text in form fields | 10.05:1 | 4.5:1 |
| `white` | `deep` | Footer headings | 18.31:1 | 4.5:1 |
| `muted-on-dark` | `deep` | Footer text | 12.67:1 | 4.5:1 |
| `accent` | `deep` | "Members only", "Pending", "Expiring soon" tags | 11.15:1 | 4.5:1 |
| `ink` | `deep` | Text in the preview banner | 16.23:1 | 4.5:1 |
| `white` | `primary-dark` | Hero, menu, toast | 17.11:1 | 4.5:1 |
| `muted-on-dark` | `primary-dark` | Hero intro | 11.84:1 | 4.5:1 |
| `white` | `primary` | Page header, membership band | 13.34:1 | 4.5:1 |
| `muted-on-dark` | `primary` | Page header intro, membership band | 9.23:1 | 4.5:1 |
| `accent` | `primary` | Page header eyebrow | 8.12:1 | 4.5:1 |
| `primary-dark` | `accent` | Main buttons; dates and calendar chips of the Society's events; focus outline there (the inner ring) | 10.42:1 | 4.5:1 |
| `primary-dark` | `member` | Dates and calendar chips of members' events | 8.36:1 | 4.5:1 |
| `primary-dark` | `white` | Selected pills, today's date, a sponsor's name over a missing logo | 17.11:1 | 4.5:1 |
| `primary-dark` | `success` | "Approve" button | 10.40:1 | 4.5:1 |
| `text-color-primary` | `primary-soft` | Default tags | 8.12:1 | 4.5:1 |
| `success` | `success-soft` | "Active", "Live" tags | 7.28:1 | 4.5:1 |
| `danger` | `danger-soft` | "Lapsed" tags | 7.43:1 | 4.5:1 |
| `muted` | `muted-soft` | Neutral tags ("Weekly", "Expired") | 6.00:1 | 4.5:1 |
| `ink` | `success-soft` | Text in success messages | 10.62:1 | 4.5:1 |
| `ink` | `danger-soft` | Text in error alerts | 11.98:1 | 4.5:1 |
| `accent` | `canvas` | The Society's mark on the page | 10.42:1 | 3:1 |
| `member` | `canvas` | A member's mark on the page | 8.36:1 | 3:1 |
| `line-strong` | `canvas` | Form field and pill borders on the page | 6.26:1 | 3:1 |
| `accent` | `surface` | The Society's mark on cards | 8.24:1 | 3:1 |
| `member` | `surface` | A member's mark on cards | 6.61:1 | 3:1 |
| `line-strong` | `surface` | Form field and pill borders on cards | 4.95:1 | 3:1 |
| `line-strong` | `deep` | Form field border against the field | 6.70:1 | 3:1 |
| `focus` | `canvas` | Focus outline (the outer ring) | 17.11:1 | 3:1 |
| `focus` | `surface` | Focus outline (the outer ring) | 13.53:1 | 3:1 |
| `focus` | `band` | Focus outline (the outer ring) | 15.51:1 | 3:1 |
| `focus` | `deep` | Focus outline (the outer ring) | 18.31:1 | 3:1 |
| `focus` | `primary` | Focus outline (the outer ring) | 13.34:1 | 3:1 |
| `focus` | `primary-dark` | Focus outline (the outer ring) | 17.11:1 | 3:1 |
| `focus` | `danger-soft` | Focus outline (the outer ring) | 13.51:1 | 3:1 |
| `focus` | `success-soft` | Focus outline (the outer ring) | 11.98:1 | 3:1 |

The focus outline is two rings, white outside and `primary-dark` inside (`app/globals.css`). At least
one of them shows on every color here, gold and lilac included, so nothing needs an outline of its own.

Pairs to avoid:

- **`primary` or `primary-light` as text:** the plums are for surfaces. Use `text-primary` for a tag and
  `text-link` for a link.
- **`line` around a form field:** it's decorative, 1.45:1 on a card. Use `line-strong`.
- **White on `accent` or `member`:** both are light. Text on them is `primary-dark`.
- **Text right on a photo:** put a solid color, or the page's blue, behind it.
  `e2e/home.spec.ts` measures the home page's words over an all-white photo, the worst case.

## Type

- **Besley** for headings (`font-serif`), **Figtree** for everything else (`font-sans`, the default).
  `app/layout.tsx` loads both with `next/font/google`, which downloads the files at build
  time and serves them from this site, so visitors' browsers never contact Google.
- Figtree loads as `display: "optional"`. When it hasn't arrived by the time the page first shows (a
  slow first visit), the page keeps its fallback font until the next full page load: Arial sized to
  match where the device has Arial, otherwise the device's own sans-serif. Swapping Figtree in late
  re-wrapped text and moved the page
  ([performance](../performance.md#late-fonts-moved-the-page-on-a-phone)). Besley still
  swaps in when it arrives. So a layout has to fit in the fallback font too, which on some devices
  is wider than Figtree: `e2e/accessibility.spec.ts` checks its twice-the-text-size pages in it.
- Both are variable fonts, so every weight is real. Headings are Besley at 600. Neither font's italics
  are loaded: the browser slants the few words that need it.
- `h1`, `h2` and `h3` get the serif, white, and the sizes and line heights below without any classes.
  Body text is 16px with a 1.6 line height.
- At a large text size on a phone, `h1`, `h2` and `h3` stop growing at 14%, 10% and 8% of the screen's
  width, so that their longest words still fit ("announcements", "moderation").

| Class          | Size                         | Use for                                               |
| -------------- | ---------------------------- | ----------------------------------------------------- |
| `text-h1`      | 36-62px, grows with the page | Page titles                                           |
| `text-h2`      | 26-36px, grows with the page | Section headings                                      |
| `text-h3`      | 20px                         | Card titles                                           |
| `text-lead`    | 19px                         | Intro paragraphs                                      |
| `text-body`    | 16px                         | Body text (the default)                               |
| `text-small`   | 15px                         | Meta lines, form labels, small buttons, pills         |
| `text-sm`      | 14px                         | Tailwind's own size                                   |
| `text-eyebrow` | 13px, bold, spaced           | The label above a section heading; add `uppercase`    |
| `text-xs`      | 12px                         | Tailwind's own size                                   |
| `text-tag`     | 11px, bold, spaced           | Tags, calendar chips, table headings; add `uppercase` |

Mind `text-small` (15px) versus Tailwind's `text-sm` (14px). The large serif figures (dates,
prices and totals at 26-44px) belong to their components (D-3).

## Spacing and corners

| Class              | Value  | Use for                                                                                 |
| ------------------ | ------ | --------------------------------------------------------------------------------------- |
| `px-gutter`        | 20px   | The page's sides                                                                        |
| `py-section`       | 56px   | Above and below a section                                                               |
| `max-w-site`       | 1160px | The content's width                                                                     |
| `pb-netlify-badge` | 64px   | Room for Netlify's badge ([decision 0038](../decisions/0038-netlify-badge-stays.md))     |
| `rounded-sm`       | 5px    | Tags, calendar chips                                                                    |
| `rounded-md`       | 8px    | Nav links, date blocks                                                                  |
| `rounded-lg`, `rounded-card` | 10px | Form fields, cards and panels                          |
| `rounded-full`     | round  | Buttons and pills                                                                       |

Nothing has a shadow. The rest is Tailwind's own spacing scale, in steps of 4px (`gap-5` is 20px).

## Changing the brand

The logo comes from the Society's current website ([decision
0014](../decisions/0014-brand-assets-from-current-site.md)), and the colors and fonts from the look
the board picked ([decision 0042](../decisions/0042-new-look.md)). To change them:

1. Change the values in the `@theme` block of `app/globals.css`.
2. Run `pnpm test`. It names each value and ratio in this file that changed and each pair that no
   longer passes. Update the tables; for a failing pair, choose a darker or lighter value.
3. For new fonts, change the two `next/font/google` calls in `app/layout.tsx`, keeping their
   `variable` names (or update the `@theme inline` block in `app/globals.css`).
4. Update the copies outside the web app, which can't read CSS variables: the React Email templates'
   colors and fonts in `emails/_lib/theme.ts`, and the colors in the Auth email templates
   (`supabase/templates/`). `pnpm test` names each color that no longer matches. On the hosted
   project, the Auth templates have to be pasted in again
   ([launch runbook](../launch/launch-runbook.md#52-auth-settings)).
5. A new `primary-dark` also means new pictures of the white logo on it: the emails' (below), the
   share image `app/opengraph-image.jpg` (1200 x 630, the logo 520px wide in the middle),
   `app/apple-icon.png` (180px) and `app/favicon.ico` (48px).
6. For a new logo, replace `components/layout/obs-logo-white.png`, the white version the dark
   header shows (384px high: three times its largest size there), and its size in
   `components/layout/site-header.tsx`. An SVG would be sharper still, if the board has one. Then
   remake the pictures of step 5. The emails' one is `public/email/obs-logo.png`: the same logo,
   240px high, with the header's blue filled in behind it, at the same path, because emails already
   sent load it from there. From the repository's root:

   ```bash
   node -e 'require(require.resolve("sharp", { paths: [require.resolve("next")] }))("components/layout/obs-logo-white.png").resize({ height: 240 }).flatten({ background: "#111743" }).png({ palette: true, quality: 100, dither: 0 }).toFile("public/email/obs-logo.png")'
   ```

   with the new `primary-dark` in place of `#111743`. If its width changed, update `EMAIL_LOGO` in
   `emails/_components/layout.tsx` and the logo's `width` in the Auth email templates. `pnpm test`
   checks that the file's size and blue match, and that the Auth templates show the same logo.
