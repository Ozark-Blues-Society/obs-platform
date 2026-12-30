# 0044 — Privacy and terms: the Artist Directory, PayPal and listing photos

Status: Accepted (Parker, 2026-12-30, Discord: "A to all 4 of them"; Q-20261230-045334-6101, Q-20261230-061826-18145, Q-20261230-075524-27705 and Q-20261230-102649-11212, option A for each).

The board's changes (decision 0041) added a public Artist Directory, a PayPal link on the Donate page and up to three photos on a classifieds listing. The privacy policy and the terms didn't cover them yet.

## Decision

**Privacy policy, What we collect**

- A new item after Classifieds: "Artist Directory. If you're an Artist member, you can fill in a public listing: your act's name, a photo, your website and social links, and an email address or phone number if you want them shown. Anyone can see it, and search engines can find it. It shows only while your membership is active, and you can opt out, or back in, on My Account. While it shows, its photo is also on the Events page, beside the gigs you send in. If you're under 18, you need a parent's or guardian's permission to publish your contact details."
- At the end of the Payments item: "If you give through PayPal instead, PayPal takes your gift under its own privacy policy and gives the Society your name, your email address and the amount. None of it reaches this website."

**Privacy policy, How we use it**

- "To run the classifieds and the events calendar." becomes "To run the classifieds, the Artist Directory and the events calendar."

**Privacy policy, How long we keep it**

- "A classifieds listing is deleted, with its photo, 30 days after it expires." becomes "A classifieds listing is deleted, with its photos, 30 days after it expires."
- A new last sentence: "An Artist Directory listing leaves the directory when your membership ends or you opt out, and we delete it with the rest of your records."

**Terms, Gigs and other things you post**

- A new item: "Artist members can have a listing in the public Artist Directory. The Society may hide any listing, and doesn't have to say why."

"Last updated" on each page becomes the day the change merges.

## Consequences

- All of it ships in one change (op-kbou4.31), before `develop` goes to `main`.
- Parker enters the PayPal link in the Studio only once the PayPal sentence is live.
- Both pages stay marked for the lawyer's review.
