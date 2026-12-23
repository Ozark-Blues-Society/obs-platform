# 0036 — Full test site on the production deploy, at a temporary domain

Status: Accepted (Parker, 2026-12-23, Discord: "yes to all relayed"; plan relayed from his laptop session).

## Decision

- **Hosting.** The pre-launch test site runs on the existing obs-platform Netlify site's **production deploy** (`main`), with a temporary custom domain of Parker's. It replaces the rehearsal on the develop branch deploy (Netlify cannot put a custom domain on a branch deploy without Netlify DNS). Parker updates it by merging `develop` into `main`; Netlify deploy credits are used only then. The temporary address is never written in the repo (same reasoning as decision 0017); docs use a placeholder such as `test.example.com`.
- **Content.** The Society's own Sanity project (Growth plan, decision 0035), with real content entered as it arrives. Sample content is clearly marked (`sample-` ids, titles starting "Sample:") so it can be deleted in one command before launch.
- **Email.** The real sending domain, `mail.<primary domain>` (decision 0005). Parker adds the Resend records in GoDaddy himself.
- **Accounts.** The Society's Supabase and Sanity projects, Zeffy (Stripe verification finished) and Resend all exist.
- **Search engines.** The production deploy stays out of search engines until launch through an explicit setting, off by default, turned on only on launch day.
- **No Society tokens on the factory server.** The starter content is imported by Parker from his laptop with his own Sanity login.

## Consequences

- The launch runbook gets a test-site section, a step moving each test-domain setting to the primary domain, and a pre-launch cleanup list (sample content, test members and payments, the level-mapping check, refunded test payments, the temporary domain and its CORS and Supabase entries).
- The real ClubExpress export stays on Parker's laptop; only its column names and shape are documented here.
