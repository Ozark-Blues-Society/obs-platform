# 0038 — Netlify's badge stays, and the pages leave room for it

Status: Accepted (2026-12-25, op-82li4).

## Decision

Netlify's free plan adds a "Powered by Netlify" badge to every page of the production deploy: at the
bottom right, on top of everything else. **The badge stays.** The site doesn't hide it or block it,
and doesn't set a Content Security Policy that would. Where it would cover something nobody can
scroll out from under it, the page leaves 64px free instead:

- **The Content Studio.** It fills the window, and the badge covered its Publish button. While the
  badge is on the page, the Studio ends 64px higher, its menu and dialogs on a phone included.
  Without the badge it has the whole window.
- **The end of every other page**, always: the site's footer and the admin screens. On a phone the
  badge covered the footer's "Terms of use" link and part of a "Remove" button on Roles.

## Why 64px

Measured on 2026-12-25 with Netlify's own script in Chromium, in windows from 320 to 1920px wide: the
badge's frame (`#nl-badge-frame`) is 194 by 64px, its button ends 56px above the bottom edge, and it
takes clicks up to 61px. It was the same in every window. The room is one value,
`--spacing-netlify-badge` in `app/globals.css`.

## If the badge changes

- Only the production deploy has it, so `e2e/netlify-badge.spec.ts` uses a stand-in of the same size,
  which can't show that Netlify changed the real one. The launch runbook's smoke tests (section 12)
  look at that. To measure it again, on a page of the production deploy, in the browser's console:
  `document.getElementById("nl-badge-frame").getBoundingClientRect()`.
- It's off by default on Netlify's paid plans, and a free team created before October 30, 2026 can
  switch it off in the project's settings
  ([Netlify's docs](https://docs.netlify.com/manage/projects/powered-by-netlify-badge/)). If it goes,
  nothing here has to change.
