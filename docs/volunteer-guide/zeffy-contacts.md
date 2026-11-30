# Member contacts in Zeffy

Zeffy keeps a contact for everyone who pays the Society through it: for a ticket, a donation or a
membership. The website keeps members' contacts in step with the details members give on the
website, so Zeffy's records and its email tool have the same names and phone numbers.

## What the website sends Zeffy

- **When a member changes their name or phone** in My Account, the website sends Zeffy their first
  name, last name and phone a moment after they save. Zeffy finds the contact by the member's email
  address (the one they sign in with), or creates one if it has none.
- **When a member removes their last name or phone** on the website, it's removed from their Zeffy
  contact too.
- **When a membership payment makes a new member's account**, the website sends Zeffy the name
  they paid with, under the email address they paid with. Zeffy has usually filed it already, at
  checkout. A payment the website finds later, in its nightly check, doesn't send it again.
- **When a member changes the email address they sign in with** in My Account (once they've used
  the confirmation links sent to both addresses), the website moves their Zeffy contact to the new
  address, with their name and phone, so it keeps their payment history. If Zeffy has no contact
  under the old address, the website files the member's details under the new one instead.

## What it leaves alone

- **Addresses.** The website doesn't keep members' postal addresses, so it never changes one in
  Zeffy.
- **What a member hasn't given the website.** If a member has no phone on the website, Zeffy keeps
  the one it has, from a ticket purchase for example.
- **Email addresses**, except when a member changes their own in My Account (above). Zeffy finds
  contacts by their address, so the website never changes one any other way.
- **Everything else.** It never deletes a contact, and a contact's payments and donation history
  stay as Zeffy has them.

## Good to know

- **Changes made in Zeffy don't last.** If you correct a member's name or phone in Zeffy, the
  website puts back what the member has on the website the next time they change their details. Ask
  the member to correct it in My Account instead.
- **If Zeffy can't be reached**, the member's details are still saved on the website. Zeffy gets
  them with the member's next change of name or phone, except a removal: if a phone or last name the
  member removed is still in Zeffy, remove it there.
- **If a contact didn't move** with a member's new address, the website's log says so (it names the
  member's profile, never an address). That happens when Zeffy can't be reached, or when the new
  address already has a contact of its own: Zeffy then keeps both. In Zeffy, change the old
  contact's email address to the new one, or merge the two contacts, so the member's payments stay
  together.
- **A sign-in address changed in the Supabase dashboard** (by a technical volunteer, for a member
  who can't get email at their old address) doesn't move the Zeffy contact. Change the contact's
  email address in Zeffy too. Otherwise the member's next change of name or phone files their
  details under a second contact, with the new address, while the old one keeps their payments.
- **When it starts.** The website sends nothing until a technical volunteer connects it to the
  Society's Zeffy account (see "Zeffy (payments)" in the README), and Zeffy accepts the changes only
  once the Society has finished Zeffy's account verification.

## Members' tickets

**My tickets** on My Account lists the tickets bought under the contact whose own email address is
the one the member signs in with. A purchase filed under another contact doesn't show there, even
under a contact that has the member's address as a second address, since that contact may be
someone else's. If you merge contacts in Zeffy, keep the member's sign-in address as the contact's
own address.
