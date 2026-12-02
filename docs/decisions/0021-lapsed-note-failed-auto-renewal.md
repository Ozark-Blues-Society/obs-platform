# 0021 — Lapsed note for a member whose auto-renewal payment failed

Status: Accepted (Parker, 2026-12-02, Q-20261201-001502-16317, option A). Amends decision 0013 for this case only.

## Decision

Zeffy retries a failed renewal payment several times over several days before cancelling it. A member on
auto-renew whose renewal failed could start a second yearly plan by renewing on our site, and then pay
twice if a Zeffy retry succeeds.

So, for a member on auto-renew whose membership has ended:
- The lapsed note says Zeffy couldn't take the renewal payment. Its button is **"Update your card on
  Zeffy"** (Zeffy then tries again). One line below it: if Zeffy has already cancelled the renewal, renew
  on our website.
- My Account's "membership has ended" card puts the Zeffy link first for them.

Everyone else keeps decision 0013's plain notice with one Renew button. The note is still transactional
and still sent once per lapse.
