# 0045 — Visitors share one read of the site's content, for at most a minute

Status: Accepted (Parker, 2026-12-30, Discord: "A", Q-20261230-181023-947).

Pages, posts and events asked Sanity for their content on every view, because their cache was never reused. That is slower, and every view counts toward the monthly requests.

## Decision

- Viewers at the same access level share one copy of pages, posts and events (op-3ad.44, PR #257). Each answer is still checked again for the person viewing it.
- A copy lasts at most a minute when nobody has the site open. If anyone has it open, an editor's change clears the copy at once.
- **The accepted trade-off:** a public page or event that an editor makes members-only can stay readable for up to a minute. Until now it was hidden at once.

## Consequences

- It merges only once a second session has repeated the access check with 12 kinds of viewer.
- Content that must never be public should be members-only from the moment it's first published.
