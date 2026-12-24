# 0026 — Zeffy membership and sponsor campaigns, as built

Status: Accepted (Parker, 2026-12-11; relayed from his laptop session and confirmed on Discord: "Yes to all relayed"). Amends decision 0020.

## Decision

**Membership campaign.** Parker built "Ozark Blues Society NWA's Membership" in the Society's Zeffy
account (type ticketing, category `MembershipV2`). Its address goes in the development dataset's Site
settings (Membership → "Zeffy membership form"), and its campaign ID and rate IDs go into the level
mapping (M-5). The IDs came from Parker's read-only lookup on his laptop. The Zeffy key stays off this
server (decision 0007).

1. **Rate names have no prices.** The rates are named **Individual** ($30), **Band** ($50) and
   **Business** ($100), not "Individual $30" as decision 0020 said. Zeffy's names are kept. The Join
   page wording and the level-mapping seed change to match them.
2. **Sponsor is not a rate in the membership campaign.** By board decision, sponsors get their own
   Zeffy membership campaign with a set of sponsor tiers. This replaces "three sponsor tiers TBD" in
   `docs/spec/board-decisions.md` §8. Parker sends the tier names, prices and benefits, and the campaign
   and rate IDs, once it is built. Until then:
   - every sponsor-tier rate maps to the member level `sponsor` (the mapping is keyed on campaign plus
     rate);
   - the Join page's Sponsor option links to the sponsor form, with a clearly marked placeholder until
     its address arrives;
   - the Studio's sponsor tiers hold each tier's name, price and benefits;
   - a payment on an unmapped rate goes to the review list, as it does now.
3. **Campaign category.** A campaign's category is a free string, and Zeffy returns `MembershipV2`.
   Any campaign category that starts with "membership", ignoring case, counts as membership, through
   one shared helper. A payment's `campaign_category` is an enum that includes `membership`; the first
   real test payment confirms it.
4. **Confirmed in Zeffy:** auto-renew is offered on every rate, and the redirect to a custom thank-you
   page is on.

The real end-to-end test (one real payment on staging, then a refund) is still a 🧑 launch step
(decision 0007).
