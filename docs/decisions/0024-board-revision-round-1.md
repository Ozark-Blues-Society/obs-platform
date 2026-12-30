# 0024 — D-4 revision round 1: the board's design notes

Status: Accepted (Parker, 2026-12-11; relayed from his laptop session and confirmed on Discord: "Yes to all relayed").

**Changed by [decision 0041](0041-board-prelaunch-feedback.md):** §1.

## Decision

The board's notes on the D-4 design are revision round 1 of the two D-4 allows.

1. **Public venue list, members-only booking contacts.** The venue list (venue names, addresses and
   details) becomes public. Booking contacts stay members-only for Band, Business and Sponsor, and must
   still not be readable by Individual members or the public through any API (decision 0001). This
   changes the benefits table in `docs/spec/board-decisions.md` §1.
2. **Venue directors add events to their own venue's section.** The board approved this as a **Change
   Order** on the demo call. It is built as its own epic, labeled `launch-2` unless it fits Launch 1
   without delaying it. An agent first writes a short design note and an estimate, so Parker can put
   the Change Order in writing. The note covers how it relates to Business members already submitting
   gigs (decision 0003).
3. **Home page section 2** (the section right under the hero) gets a more stylistic look. An agent
   proposes two or three options, with phone and desktop screenshots, and Parker picks one.
4. **Zeffy sales tax on the online shop:** Parker handles this himself. No agent action, and no contact
   with Zeffy.
5. **Newsletter:** an agent files a short plan for Parker: what is built, the human steps left
   (MailerLite account, key in Netlify, DNS records, importing the current list) and the fastest way to
   send the first issue.

## Not changed

- P-6, P-7 and Q-5 go ahead under decision 0027, not under this record.
- `/design-preview` stays until the round 1 revisions are done (op-ise.13).
