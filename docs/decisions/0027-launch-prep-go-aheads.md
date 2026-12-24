# 0027 — Launch prep go-aheads: G-1, P-6, P-7, Q-5, Resend, preview, volunteers

Status: Accepted (Parker, 2026-12-11; relayed from his laptop session and confirmed on Discord: "Yes to all relayed").

## Decision

1. **G-1 ClubExpress importer: go, on synthetic data only.** It is built and tested with made-up
   members. Importing the real member export is still a 🧑 gate (real people's personal data).
2. **P-6 Donate, P-7 Contact/privacy/terms/404 and the Q-5 runbook go ahead now.** Unknown values use
   clearly marked placeholders: the Zeffy addresses, the old site's URLs and Society details. Legal and
   policy text is marked **"for client review"**; approving it is still a 🧑 gate. Executing the Q-5
   runbook stays 🧑.
3. **Resend.** Parker has the Society's Resend account and has added the sending domain. He sets
   `RESEND_API_KEY` in Netlify himself. The key never goes on the factory server, in Discord or in the
   repo. This updates decision 0010's "no environment variables on Netlify for now": Parker adds
   `RESEND_API_KEY` and `EMAIL_FROM` (`noreply@mail.<Society domain>`, decision 0005) himself. He adds the DNS records in GoDaddy himself. The Resend guide keeps its FILL IN values until he
   sends the records (op-04s.4).
4. **The preview site stays unlocked** until launch.
5. **Q-20261208-165647-10219 (volunteer list in the admin): option A.** The volunteer form stays as
   built; no stored volunteer list in the admin.
6. **Q-20261211-021023-26386 (P-6 Zeffy donation form): option A.** Parker creates the donation form in
   the Society's Zeffy account now and sends its address. An agent puts it in the development dataset's
   Site settings (Donate page → "Zeffy donation form"). The form keeps Zeffy's own thank-you page,
   because a redirect opens inside the embed. A real donation and refund is still a 🧑 launch step
   (decision 0007).
