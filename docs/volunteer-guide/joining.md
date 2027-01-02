# How members join and renew

For the membership manager, administrators and editors. People join the Society, and members
renew, on the website's **Membership** page (the **Join** button in the header). Payments go
through Zeffy, the service that takes the Society's payments. This page explains what members see
and where the settings are, so you can answer their questions.

## What members see

1. **The Membership page** lists the two levels to choose from, Individual and Artist, with their
   yearly price, who each is for and its benefits, and says how old members have to be. **Sponsor
   the Society**, below them, has the Sponsor level.
2. **Sign in first.** The page asks people to sign in first and to pay with the same email address
   they sign in with. That address is how the website matches a payment to a member. Someone who
   isn't a member yet can't sign in. They pay with the address they'd like to use, and the website
   emails them a link to sign in once the payment comes through.
3. **Join.** Each level has a **Join** button. It opens the Society's membership form on Zeffy.
   Zeffy can't be told which level was pressed, so the page says which option to choose on the form
   ("On Zeffy's form, choose Artist"). On the form, members can choose whether their membership renews
   by itself each year. Sponsors have a form of their own on Zeffy, with a rate for each sponsor
   tier: the Sponsor card's **Join** button opens it, and they choose their tier there. The Artist
   card says that the Artist Directory is public, and the form asks Artists whether they want a
   listing in it.
4. **After paying,** Zeffy sends them back to the website's thank-you page. If they're signed in,
   it shows their membership as soon as the payment has been recorded, usually within seconds.
   Otherwise it says the website will email them once it's confirmed. Their membership then shows on
   **My Account**.

Renewing works the same way: a member whose membership has ended, or ends soon, presses **Join** on
their level and pays again. The renewal reminders and My Account's **Renew** button lead to the same
page. A member on yearly auto-renew doesn't need to do anything. The page tells them so, and so do
the renewal notices they get instead of the reminders, which link to Zeffy (see
[Membership statuses and automatic emails](membership-emails.md#the-emails-members-get)). If Zeffy
can't take the renewal payment and the membership ends, the page and My Account send them to Zeffy
first, to update their card. They choose a level on the page only if Zeffy has already cancelled the
renewal.

Zeffy keeps the card and the auto-renew of a membership paid online. Members change them on Zeffy,
not on the website. My Account's membership card shows whether auto-renew is on. For members who
paid online on Zeffy, or who are on auto-renew, it also has a **Manage payment or auto-renew on
Zeffy** link.

## Where the settings are

- **The Zeffy form's address:** in the Studio, **Site settings → Membership → Zeffy membership
  form**. In Zeffy, open the membership form, press **Share**, and copy its link. It looks like
  `https://www.zeffy.com/en-US/ticketing/your-form-name`. Paste it in and press **Publish**. Until
  it's filled in, the Membership page shows a placeholder saying online joining opens soon,
  instead of the Join buttons.
- **The sponsor form's address:** **Site settings → Membership → Zeffy sponsor form**, copied the
  same way from the sponsor form's **Share** button. Until it's filled in, the Sponsor card shows a
  placeholder saying sponsor sign-up opens soon, instead of its Join button.
- **The benefits:** **Site settings → Membership → Membership benefits** (see
  [Site settings](site-settings.md)).
- **The prices** are set on Zeffy's form, one option per level. The website shows them too, so when
  the board changes a price, change it on the Zeffy form and ask the website's developers to change
  it on the website. Keep the form's options named like the levels (Individual and Artist),
  because the Membership page tells members which one to choose. The sponsor tiers' names, prices
  and benefits are in the Studio too (see [Sponsor tiers](sponsors.md#sponsor-tiers)): keep them the
  same as on the sponsor form.
- **The question about the Artist Directory** is on the membership form in Zeffy, under
  **Questions**, for the Artist option only. The website knows it by the words "Artist Directory",
  and reads the answer by its words, so keep the question and its two answers as they are. Keep it
  optional too: if it's required, Zeffy refuses the check and cash payments that the website records
  there for Artists.
- **The thank-you page:** in Zeffy's campaign editor, the setting to send payers to a custom
  thank-you page should point to the website's `/join/thanks` page, on the membership form and on
  the sponsor form.

## Questions members ask

- **"I paid, but My Account doesn't show my membership."** Check which email address they paid
  with on Zeffy. If it isn't the one they sign in with, the website recorded the membership on a
  new account for the address they paid with, and emailed that address a welcome with a sign-in
  link: they can sign in with it instead. A payment the website couldn't apply by itself waits on
  the [Payment review](payment-review.md) screen. When its card there names them, My Account and the
  Membership page tell them that we have their payment and are checking it, so they don't need to pay
  again.
- **"Which option do I choose?"** The one named on the card they pressed **Join** on, for example
  **Artist** for a band. Sponsors choose their sponsor tier on the sponsor form.
- **"I said no to the Artist Directory. Can I still be in it?"** Yes. On **My Account**, under
  **Your artist listing**, they press **Opt back in** and fill in their listing. An Artist who said
  yes, or skipped the question, only has to fill it in. Anyone in the directory can opt out in the
  same place.
- **"Can my child join?"** Yes, from the age of 13. Members under 18 need a parent's or guardian's
  permission. The Membership page, the privacy policy and the terms of use all say so; the website
  doesn't ask anyone's age.
- **"Can I pay by check or cash?"** Yes: the membership manager records those payments on the
  [member list](members.md#recording-a-check-or-cash-payment), and Zeffy emails them its
  confirmation.
- **"How do I update my card or stop auto-renew?"** On Zeffy. On **My Account**, they press
  **Manage payment or auto-renew on Zeffy** on the membership card. It opens Zeffy's sign-in page
  (zeffy.com/login), where they sign in with the email address they paid with. The first time,
  Zeffy emails them a link to set a password. Then they open the membership under **My
  transactions** and choose **Update payment method** or **Cancel Renewal**. The **Manage recurring
  donation** button at the top of Zeffy's confirmation email leads to the same place. Cancelling
  the renewal doesn't end the membership: it lasts until its renewal date. A member who paid by
  check or cash has nothing to manage on Zeffy, so their card has no link. To get auto-renew, they
  renew online and leave auto-renew on.
