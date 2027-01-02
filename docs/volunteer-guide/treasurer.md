# The treasurer's guide

For the treasurer, or whoever looks after the Society's money. Zeffy, the service that takes the
Society's payments, keeps the record of every payment and sends every receipt, except for gifts made
through PayPal. The website keeps the memberships: who is a member, at which level, and until when.
This page shows where each kind of payment ends up and what the treasurer does on the website. The
other pages it links to have the details.

## What you need

- **A sign-in to the Society's Zeffy account**, from whoever manages that account. Payments,
  refunds and receipts are all in Zeffy.
- **A sign-in to the Society's PayPal account**, if the Donate page has a PayPal link. Gifts made
  there are only in PayPal.
- **An account on the website with the Membership Manager role**, to record check and cash
  payments and to review the payments the website can't apply by itself. The account you sign in
  with as a member works: ask an administrator to give it the role on the [Roles](roles.md) screen.

## Where each payment ends up

| Payment                           | Paid                                         | Recorded                                                   |
| --------------------------------- | -------------------------------------------- | ---------------------------------------------------------- |
| A membership, online              | On Zeffy's membership form, from the website | In Zeffy, and the website records the membership by itself |
| A membership, by check or in cash | To the Society                               | On the website, by you; the website adds it to Zeffy       |
| Event tickets and donations       | On Zeffy                                     | In Zeffy only                                              |
| A donation through PayPal         | On PayPal, from the link on the Donate page  | In the Society's PayPal account only                       |

Zeffy emails the payer a receipt for every payment it has. For a check or cash payment, it emails
its confirmation once the website has added the payment to Zeffy. The website sends no receipts of
its own.

Neither Zeffy nor the website hears about a gift made through PayPal. So Zeffy sends no receipt for
it, and it isn't in Zeffy's reports. The donor's name and email address are with the payment in the
PayPal account. The link itself is set in the Content Studio (see
[The Donate page](site-settings.md#the-donate-page)).

## Recording a check or cash payment

Open the **Members** screen, find the member and select their name. Under **Record a check or cash
payment**, choose **Check** or **Cash**, make sure the level and the day it was paid are right,
then select **Record payment**. The membership is extended at once, and the website adds the payment to Zeffy,
which emails the member its confirmation.

![A member's page on the Members screen: their details, the form to record a check or cash payment with Check chosen, the Artist level and today's date, and their payments below](images/member-page.png)

The amount recorded is always the level's yearly dues: record anything given on top, such as a
donation, in Zeffy. For someone without an account, record the payment in Zeffy instead, and the
website makes their account. Every step and what to do when something goes wrong:
[Recording a check or cash payment](members.md#recording-a-check-or-cash-payment).

### Payments not in Zeffy yet

If the website can't add a payment to Zeffy straight away, the payment still counts for the
membership, and it's listed at the top of the member list under **Not in Zeffy yet**, with the
reason. The website tries again every night. Until Zeffy has it, it isn't in Zeffy's records or
reports, and the member hasn't had Zeffy's confirmation.

![The Not in Zeffy yet list: one check payment from Lou Hartley for Artist, because the website isn't connected to Zeffy yet](images/members-not-in-zeffy.png)

What each reason means and who fixes it: [Payments not in Zeffy yet](members.md#payments-not-in-zeffy-yet).

## Refunds and disputes

Refunds are made in Zeffy, not on the website. When a membership payment is refunded in full, or a
buyer disputes it with their bank and the Society loses, the website doesn't end the membership by
itself: the payment waits on the **Payment review** screen for someone to decide, and the card says
whether it changed a membership. See [Reviewing membership payments](payment-review.md).

A check or cash payment recorded on the website by mistake can't be changed or removed there: ask
the website's technical contact.

## Prices and rates

- **Membership prices** are set on Zeffy's membership form, one option (a "rate") for each level.
  The website shows the prices too, so when the board changes one, change it on the form and ask
  the website's developers to change it on the website (see
  [Where the settings are](joining.md#where-the-settings-are)).
- **A new rate** on the form (to change a price, the Society replaces a rate) is new to the
  website. Its first payment waits on the Payment review screen until an administrator adds the
  rate to the level mapping (see [Adding a new rate](payment-review.md#adding-a-new-rate)). Tell an
  administrator before you change the form, so the first payments aren't held up.
- **Discount codes**, such as the Sponsor discount on event tickets, are made in Zeffy. The codes
  members see on My Account are typed in the Content Studio (see
  [Member perk codes](site-settings.md#member-perk-codes)).

## Membership numbers

The **Totals** table on the Members screen counts the members of each level by status, and
**Export CSV** downloads the member list as a spreadsheet file (see
[The member list](members.md)). For the books, use Zeffy's records: every payment ends up there,
except gifts made through PayPal, which are in the Society's PayPal account. The website doesn't
connect to accounting software.
