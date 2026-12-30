# Roles

Roles decide which volunteers can use the website's admin screens. Only administrators can give
and remove roles, on the **Roles** screen, which also links [venue directors](#venue-directors) to
their venues. Open it by adding `/admin/roles` to the website's address, for example
`https://<the Society's website>/admin/roles`, and sign in if the website asks. Anyone else who
opens it is told that only administrators can give and remove roles.

![The Roles screen: what each role is for, the Give someone a role form with an email address and a role to choose, and the four people with roles, each with a Remove link](images/roles.png)

## What each role is for

- **Administrator**: gives and removes roles, this one included, hides
  [artist listings](artist-directory.md) or shows them again, and keeps the
  [level mapping](payment-review.md#the-level-mapping) for membership payments.
- **Membership Manager**: looks after member records: the member list, exports, check or cash
  payments, and the [payment review list](payment-review.md).
- **Moderator**: reviews [classified listings](classifieds-moderation.md) before they go live.
- **Editor**: edits the website's content in the Content Studio, manages
  [members-only files](members-only-files.md) and makes the
  [monthly email digest](monthly-digest.md) (hidden for now, with the blog).

Someone can have more than one role. The admin screens are [Members](members.md), Roles,
Members-only files, Monthly digest (hidden for now, with the blog), the Classifieds queue, the
[Artist Directory](artist-directory.md) (for administrators) and Payment review.

**Editors also need a Content Studio sign-in.** The Studio has its own sign-in, set up in Sanity
(see [Content Studio](content-studio.md#signing-in)). Giving someone the Editor role on the website
doesn't do that for them.

## Giving someone a role

Everyone with a role needs an account on the website first, the same kind members have. Ask them
which email address they sign in with.

1. Under **Give someone a role**, type their email address.
2. Choose the role.
3. Select **Give role**.

The screen confirms it, for example "Dale Ramsey now has the Moderator role", and they appear under
**People with roles**. If no account uses that address, the screen says so: check the spelling, or
ask which address they use.

## Removing a role

Under **People with roles**, find the person and select **Remove** next to the role. The screen
confirms it, and someone left with no roles drops off the list. To give a role back, give it again.

## There's always an administrator

The website always keeps at least one administrator, so someone can always manage roles. It
refuses to remove the last one. To hand the role over:

1. Give the new person the Administrator role.
2. Remove your own.

Once your Administrator role is gone, you can't open the Roles screen any more.

## Venue directors

A venue director is a member who adds events at their own venue, from My Account. An editor reviews
each event before it goes live: see
[Events venue directors send](events-and-venues.md#events-venue-directors-send). Being a director
isn't a role: it opens no admin screen and needs no Content Studio sign-in.

Once you link them, a **Your venue** card shows on their My Account, with a link to the venue's page
and an **Add an event** button. The form has the venue filled in, and takes the title, date, start
time, price, description and a photo. For a show somewhere else, they use **Submit a gig**, as other
members do. Nobody else sees the card.

- A director needs an **active membership**, at any level. If theirs lapses, their link stays, but
  they can't add events until it's active again. The list says so under their name.
- The venue must be published in the Content Studio (see [Venues](events-and-venues.md#venues)). If
  an editor unpublishes or deletes it, the link does nothing, and the list says the venue isn't
  published any more. Remove the link, or ask an editor to publish the venue again.
- A venue can have more than one director, and a director more than one venue.

![The Venue directors section of the Roles screen: what a venue director does, the form with an email address and a venue to choose, and the current venue directors, each venue with a Remove link](images/roles-venue-directors.png)

### Linking a director to a venue

Ask the member which email address they sign in with.

1. Under **Venue directors**, type their email address.
2. Choose the venue. The list has the venues published in the Content Studio.
3. Select **Add director**.

The screen confirms it, for example "Grace Holloway now directs The Riverside Tap", and they appear
under **Current venue directors**. If their membership isn't active, the confirmation says they can
add events once it is. If no account uses that address, the screen says so: check the spelling, or
ask which address they use.

### Removing a director

Under **Current venue directors**, find the person and select **Remove** next to the venue. The
screen confirms it, and they can't add events at that venue any more. Events of theirs that are
already published stay until an editor takes them down, and any still waiting stay in **Member
submissions** for an editor to publish or decline.
