# 0033 — The five-year record limit counts from when a membership ends

Status: Accepted (Parker, 2026-12-21, Discord, Q-20261221-215109-15119: "A").

## Decision

The privacy policy's "the Society keeps its own records for at most 5 years" (decision 0029) counts from the day a membership ends:

- The website deletes a former member's account and payment records 5 years after their membership ends.
- The ClubExpress import (G-2) leaves out anyone whose membership ended more than 5 years ago.
- Current members keep their whole history.

Payment records held by Zeffy follow Zeffy's own retention policy (decision 0029).

## Consequences

- The automatic deletion can be built after launch: records made by the new website can't reach 5 years before 2031, so only imported former members could reach the limit sooner. The import filter is needed for G-2.
- Parker did not treat this work as a Change Order.
