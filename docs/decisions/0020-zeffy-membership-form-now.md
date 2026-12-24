# 0020 — The Society's Zeffy membership form is created before launch

Status: Accepted (Parker, 2026-11-29, Q-20261129-222701-863, option A). Amended by decision 0026 (rate names, Sponsor campaign).

## Decision

The Zeffy membership form is created now, not at launch prep, so the Join flow can be tried end to end
before launch. Creating it is an accounts step done by Parker or the Society in the Society's Zeffy
account, never by an agent. Nothing is charged until someone pays.

Form settings:
1. Zeffy → New campaign → Membership. One yearly rate per level, named exactly **Individual $30**,
   **Band $50**, **Business $100**, **Sponsor $500**. Auto-renew offered (members can untick it). The
   names must match, because the Join page tells people which option to pick.
2. Turn on "redirect to a custom thank-you page" and set it to the production site's `/join/thanks`.
3. When Parker sends the form's address, an agent puts it in the development dataset's Site settings
   (Membership → "Zeffy membership form"). The campaign ID and the four rate IDs go into the level
   mapping (M-5).

The real end-to-end test (one real payment on staging, then a refund) is still a 🧑 launch step
(decision 0007).
