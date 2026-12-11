# Newsletter plan

**For:** Parker. **Why:** decision [0024](../decisions/0024-board-revision-round-1.md) §5.
**Status:** the website's part is built and tested. Everything left is a human step: accounts,
DNS, real people's addresses and production settings are human gates
([`HUMAN_GATES.md`](../HUMAN_GATES.md)).

**In short:**

- **Built:** the blog's signup box, the member sync to MailerLite, the two email switches on My
  Account, and the Monthly digest screen that makes each issue.
- **Left:** the MailerLite account, its DNS records, importing the current list, and the key in
  Netlify.
- **Fastest first issue:** about a day, once the site is live and the list export is in hand. Set
  up the account, the DNS records and the import on day one, then paste the digest into MailerLite
  and send. The key can come later. A list of more than 250 needs a paid plan first.

## What's built

- **Signup box.** "Get the blog in your inbox", at the end of the blog page, adds a visitor to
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
   - **Plan.** Free covers 250 subscribers, 2,500 emails a month and 2 user seats. Count the
     members, lapsed ones too (the sync adds them all), and the current list together, each
     address once. Past 250 on Free, sending stops and the site can't add anyone either, so more
     means a paid plan: Comfort, from $12 a month, with 3 seats.
   - **Nonprofit discount:** 30% off any paid plan. Ask MailerLite Support for it, with proof of
     nonprofit status such as the IRS tax exemption letter, **before** buying a plan: they
     answer within 7 days, and nothing paid before they approve it is refunded.
   - **Sender:** an address at the Society's main domain, such as `news@`, not at `mail.` (that's
     Resend's, decision [0005](../decisions/0005-resend-sending-subdomain.md)). **Reply-to:** an
     address someone reads, since nothing on the domain receives email.
2. **DNS records.** Three MailerLite records and one DMARC record in GoDaddy: about 10 minutes,
   then usually up to a day before MailerLite shows **Authenticated**. Step by step:
   [`mailerlite-and-dmarc-dns-records.md`](mailerlite-and-dmarc-dns-records.md).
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

Also, before any issue: the Society's mailing address in the Content Studio, **Site settings** →
**Footer**. MailerLite asks for it in every newsletter, and the digest's footer shows it.

## The fastest way to send the first issue

Send it to the imported list. Don't wait for the key:

1. **Day one:** make the account, add the DNS records and import the list (steps 1 to 3 above).
   A list of more than 250 addresses needs the paid plan before the import, since the 14-day
   trial stops at 250 too. Ask Support for the discount first, then buy at once and pay full price
   until the next billing period, or wait for their answer (up to 7 days).
2. On the live site, an editor adds the mailing address and publishes at least one post with
   **Include in the monthly email digest** on.
3. **Once MailerLite shows Authenticated:** open `/admin/digest`, choose the month and select
   **Copy the newsletter**. In MailerLite, create a campaign with the **Custom HTML editor**,
   paste, choose the **Newsletter** group only, send yourself a test, then send. Every step:
   [Sending it from MailerLite](../volunteer-guide/monthly-digest.md#sending-it-from-mailerlite).

Members who aren't on the old list get the next issue: once the key is set, the sync puts them on
the list. No posts on the live site yet? Write the first issue in MailerLite's own editor, and the
digest takes over from the next one.

## Your decisions

- **The plan:** Free if the members, lapsed ones too, and the list together fit in 250, otherwise
  Comfort with the nonprofit discount.
- **The sender and reply-to addresses.**
- **Who writes the newsletter:** an Editor on the site with a MailerLite seat. Board decisions list
  the newsletter writer as pending.
- **The first issue:** to the old list as soon as it's ready (above), or after the key, so members
  who aren't on the old list get it too.

MailerLite facts checked on 2026-12-11: [pricing](https://www.mailerlite.com/pricing), the
[Free plan update](https://www.mailerlite.com/help/free-plan-update-faq), the 14-day
[trial](https://www.mailerlite.com/help/what-is-included-in-mailerlite-s-14-day-premium-trial), the
[nonprofit discount terms](https://www.mailerlite.com/legal/terms-for-nonprofit-discount),
[importing](https://www.mailerlite.com/help/how-to-import-subscribers),
[unsubscribed recipients](https://www.mailerlite.com/help/everything-about-unsubscribed-recipients)
and [account reviews](https://www.mailerlite.com/help/why-is-my-account-under-review).
