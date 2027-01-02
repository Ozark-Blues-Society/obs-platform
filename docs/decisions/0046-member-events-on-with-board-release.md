# 0046 — Members posting events goes on with the board's release

Status: Accepted (Parker, 2027-01-02, Discord: "Record as A. I added the key"). Answers Q-20270102-032525-22972.

Changes the timing in [decision 0003](0003-member-gig-submission.md), which put this in Launch 2. Who may post is in [decision 0041](0041-board-prelaunch-feedback.md): every active member.

## Decision

- **Members can post events from the release that carries the board's changes** (launch runbook, 9.3), not in Launch 2.
- Parker has set `SANITY_API_WRITE_TOKEN`, an Editor token, in Netlify. It takes effect with that release's deploy, so it needs no deploy of its own. `/api/health` then says `"sanityWriteToken":true`.
- **Nothing a member sends shows until an editor publishes it.** Someone with the Editor role checks "Member submissions" in the Studio.
- The same token turns on **Add an event** for venue directors ([decision 0030](0030-venue-director-events.md)). Nobody sees it until an administrator links a director to a venue.
