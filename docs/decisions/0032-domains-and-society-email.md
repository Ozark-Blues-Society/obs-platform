# 0032 — Domains, Society email and removing the design preview

Status: Accepted (Parker, 2026-12-21, Discord: "Yes to all relayed"; answers relayed from his laptop session, plus "Design preview can be deleted").

## Decision

**Domains.** The Society owns three domains. One is primary; the other two and every www name are Netlify domain aliases that redirect with a 301 to the primary. No real domain is written in the repo (decision 0017): docs use placeholders such as `primary.example.org`, `alias-one.example.org` and `alias-two.example.com`, and Parker gets the real values outside the repo.

- DNS for each domain in GoDaddy, SSL for all of them.
- Supabase auth URLs, Sanity CORS and Resend name only the primary domain.
- The site's transactional emails keep decision 0005's sending subdomain, on the primary domain.
- The old site's redirect map works whichever domain a visitor arrives on.

**Society email.** The Society's contact email changes to the spelling Parker gave. It is used in the privacy policy (data requests), as the newsletter reply-to, and replaces the older address wherever the site or its content shows it (the footer email and Site settings). The value lives in Site settings, not in code.

**Design preview.** Round 1 revisions are done (decision 0024), so `/design-preview` and its sample content are removed (op-ise.13). This updates decision 0024's "stays until round 1 is done" line.
