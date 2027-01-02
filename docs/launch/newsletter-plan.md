# Newsletter plan

**For:** Parker. **Why:** decision [0024](../decisions/0024-board-revision-round-1.md) §5.
**Status:** the website's part is built and tested, and the plan is decided (decision
[0031](../decisions/0031-newsletter-plan.md), December 21, 2026). Everything left is a human step:
accounts, DNS, real people's addresses and production settings are human gates
([`HUMAN_GATES.md`](../HUMAN_GATES.md)).

**Since December 30, 2026** (decision [0041](../decisions/0041-board-prelaunch-feedback.md)) the signup
box is on the home page and part of Launch 1: it needs the key (step 4), not the first issue. The blog
is hidden, and with it the Monthly digest screen, so the Society writes each issue in MailerLite's own
editor, the first one included. What this page says about the digest holds again once the blog is
shown.

**In short:**

- **Decided:** the plan (Free, until the list reaches 250), the sender, the reply-to address and who
  writes it ([the decisions](#the-decisions)). **Still open:** the date of the first issue.
- **Built:** the home page's signup box, the member sync to MailerLite, the two email switches on My
  Account, and the Monthly digest screen that makes each issue.
- **Left:** the MailerLite account's DNS records (under way on December 29, 2026), importing the
  current list, and the key in Netlify.
- **Fastest first issue:** about a day, once the site is live and the list export is in hand. Set
  up the account, the DNS records and the import on day one, then paste the digest into MailerLite
  and send. The key can come later.

## What's built

- **Signup box.** "Get our newsletter", on the home page below About, adds a visitor to
  MailerLite's `Newsletter` group. MailerLite emails them a link to confirm first (decision
  [0015](../decisions/0015-mailerlite-newsletter-signup.md)). Limits stop scripts: 1 signup per
  address, 5 per internet connection and 100 for the whole site a day.
- **Member sync.** Every night, and after a change to a membership, an address or a name, the site
  puts each member in MailerLite groups by status (active, expiring, lapsed) and level, so a
  campaign can go to just the members it's for. The first time, it also puts them on both lists
  (lapsed members aside), as active subscribers with no confirmation email (decision
  [0019](../decisions/0019-members-skip-mailerlite-confirmation.md)). It never resubscribes
  anyone who unsubscribed.
- **Email switches.** My Account → **Newsletter and announcements**: **Monthly newsletter** and
  **Event announcements** (decision [0016](../decisions/0016-email-preference-switches.md)). They
  read and change MailerLite itself, so they always match its unsubscribe link.
- **Monthly digest.** An editor opens `/admin/digest`, picks the month and copies a ready
  newsletter in the Society's colors: the month's blog posts marked **Include in the monthly email
  digest**, members-only ones with only a headline and a link to sign in or join. It's pasted into
  MailerLite, which sends it. It needs no API key.

The box, the switches and the sync stay hidden and off until `MAILERLITE_API_KEY` is set. Guides
for volunteers: [Monthly email digest](../volunteer-guide/monthly-digest.md) and
[Member groups in MailerLite](../volunteer-guide/mailerlite-groups.md).

## What's left

1. **The MailerLite account**, in the Society's name. Choose "nonprofit" as the industry when
   signing up.
   - **Plan:** Free, until the list reaches 250. It covers 250 subscribers, 2,500 emails a month
     and 2 user seats. Past 250, sending stops and the site can't add anyone either.
   - **When to revisit it.** Count before the import, and again before the key (step 4): the current
     list and the members, lapsed ones too (the sync adds them all), each address once. If a step
     would take the list past 250, Parker revisits the plan before that step. The paid plan would
     be Comfort, from $12 a month, with 3 seats.
   - **Nonprofit discount:** 30% off any paid plan. Ask MailerLite Support for it, with proof of
     nonprofit status such as the IRS tax exemption letter, **before** buying a plan: they
     answer within 7 days, and nothing paid before they approve it is refunded.
   - **Sender:** a no-reply address on the Society's primary domain (decision
     [0032](../decisions/0032-domains-and-society-email.md)), not at `mail.` (that's Resend's,
     decision [0005](../decisions/0005-resend-sending-subdomain.md)). Parker has the real address:
     it's never written in this repository (decision
     [0017](../decisions/0017-deploy-address-not-in-repo.md)).
   - **Reply-to:** the Society's email, the **Contact email** in the Content Studio (**Site
     settings** → **Footer**). MailerLite needs it entered too, or replies go to the no-reply
     address, which nobody reads.
2. **DNS records.** Three MailerLite records and one DMARC record in GoDaddy, on the primary domain
   only: about 10 minutes, then usually up to a day before MailerLite shows **Authenticated**. Step
   by step: [`mailerlite-and-dmarc-dns-records.md`](mailerlite-and-dmarc-dns-records.md).
3. **Import the current list.** The board's mailing list export is still pending. In MailerLite:
   **Subscribers** → **Add subscribers** → **Import from a CSV or TXT file**, and add them to a
   group named exactly `Newsletter`, the name the site looks for.
   - Import only people who are still subscribed. If the export also lists people who
     unsubscribed, import them into a group of their own, then **Move to unsubscribed**, so the
     member sync never signs them up again. They count toward the plan's limit until its billing
     period resets.
   - Once the list is exported, stop sending from wherever the current newsletter goes out, so
     nobody gets both and no one's unsubscribe is missed.
   - These are real people's addresses: keep the file on your own computer, never on the factory
     server or in the repository.
   - An import can start a MailerLite account review, which pauses sending until it's done and
     may ask where the list came from: answer within 30 days, or MailerLite closes the account.
     Import a day or two before the first send.
4. **The key in Netlify.** `MAILERLITE_API_KEY` turns on the box, the switches and the sync. It
   goes straight from MailerLite into Netlify. Follow
   [runbook step 15.1](launch-runbook.md#151-mailerlite-the-newsletter-box-email-switches-member-groups-the-digest).
   Before the key, it turns on MailerLite's **Double opt-in for API and integrations**, checks
   with one `curl` that members won't get a confirmation email, and counts them against the plan.
   The sync runs in the daily job, so it needs `CRON_SECRET` too. It reaches today's members once
   they're imported from ClubExpress ([`clubexpress-import.md`](../clubexpress-import.md)).

Also, before any issue:

- The Society's mailing address in the Content Studio, **Site settings** → **Footer**. MailerLite
  asks for it in every newsletter, and the digest's footer shows it.
- The writer needs the Editor role on the site ([Roles](../volunteer-guide/roles.md)) and one of
  Free's two MailerLite seats. The guide to train them with is
  [Monthly email digest](../volunteer-guide/monthly-digest.md).

## The fastest way to send the first issue

The date is decided later (decision 0031). When it is, send to the imported list. Don't wait for
the key:

1. **Day one:** make the account, add the DNS records and import the list (steps 1 to 3 above).
   If the list alone is over 250 addresses, revisit the plan before the import, since the 14-day
   trial stops at 250 too. A paid plan then means asking Support for the discount first, and either
   buying at once, at full price until the next billing period, or waiting for their answer (up to
   7 days).
2. On the live site, an editor adds the mailing address and publishes at least one post with
   **Include in the monthly email digest** on.
3. **Once MailerLite shows Authenticated:** open `/admin/digest`, choose the month and select
   **Copy the newsletter**. In MailerLite, create a campaign with the **Custom HTML editor**,
   paste, choose the **Newsletter** group only, send yourself a test, then send. Every step:
   [Sending it from MailerLite](../volunteer-guide/monthly-digest.md#sending-it-from-mailerlite).

Members who aren't on the old list get the next issue: once the key is set, the sync puts them on
the list. No posts on the live site yet? Write the first issue in MailerLite's own editor, and the
digest takes over from the next one.

## The decisions

Parker's answers, December 21, 2026 (decision [0031](../decisions/0031-newsletter-plan.md)):

| Question | Answer |
| --- | --- |
| The plan | Free until the list reaches 250 subscribers, then revisit. Ask Support for the nonprofit discount before buying. |
| The sender | A no-reply address on the Society's primary domain. Parker has it. |
| The reply-to | The Society's email, as set in Site settings. |
| Who writes it | Someone the Society already has. Parker trains them. |
| The first issue | The date is decided later. It can go to the old list as soon as that's ready (above), or wait for the key, so members who aren't on the old list get it too. |

MailerLite facts checked on 2026-12-11: [pricing](https://www.mailerlite.com/pricing), the
[Free plan update](https://www.mailerlite.com/help/free-plan-update-faq), the 14-day
[trial](https://www.mailerlite.com/help/what-is-included-in-mailerlite-s-14-day-premium-trial), the
[nonprofit discount terms](https://www.mailerlite.com/legal/terms-for-nonprofit-discount),
[importing](https://www.mailerlite.com/help/how-to-import-subscribers),
[unsubscribed recipients](https://www.mailerlite.com/help/everything-about-unsubscribed-recipients)
and [account reviews](https://www.mailerlite.com/help/why-is-my-account-under-review).
