# 0038 — Design approved (D-4); board-demo content stays until final approval

Status: Accepted (Parker, 2026-12-26, Discord: "yes to all relayed"; relayed from his laptop session).

**Changed by [decision 0042](0042-new-look.md):** the look is reopened; the layouts stay approved.

## Decision

- **D-4 Design Approval is given.** The board is happy with the latest design revisions and has no outstanding notes. The human gate (op-i9b) is closed.
- **The board-demo content stays in the Society's production dataset for now.** These are the documents made for the board demo on 2026-12-02: made-up events, venues and posts, plus 8 sponsors and a sponsor tier. They don't have the `sample-` id prefix, so the sample deletion in `docs/launch/starter-content.md` doesn't remove them.
- **They are deleted only after the board gives final look-and-feel approval**, and before launch on the real domain. Parker decides when.

## Consequences

- The launch runbook's pre-launch cleanup gets a separate step for the board-demo content, next to the sample deletion, so neither is missed.
