# Content Studio

This page covers the basics that work the same for everything you edit. Each kind of content has
its own page: [Pages](pages.md), [Events and venues](events-and-venues.md) (including the venue
directory), [Blog posts](blog-posts.md), [Sponsors](sponsors.md), [People](people.md) and
[Site settings](site-settings.md). Where something isn't decided yet, this page says so.

The Content Studio is where you change what the website shows. Open it by adding `/studio` to the
website's address, for example `https://<the Society's website>/studio`. It works on a phone, but a
computer is easier for longer edits.

The list on the left follows the website: Pages, Events, Blog posts, Sponsors, Sponsor tiers,
Venues, Directory entries and People, with Site settings at the bottom. Member submissions, just
under Events, holds the gigs members sent, and the events venue directors sent, that wait for an
editor (see [Gigs members send](events-and-venues.md#gigs-members-send)). Every field in a form has
a short note under it that says what it's for. A field the Studio marks in red needs fixing before
you can publish. The **Powered by Netlify** badge in the bottom right corner isn't part of the
Studio: it belongs to the company that hosts the website, and you can leave it alone.

![The Content Studio with Events open: the list of content on the left, the events in the middle, and an event's form on the right, with its title, web address and date, and the Publish button at the bottom](images/studio-event.png)

## Signing in

The Studio has its own sign-in, separate from Society membership. It comes from Sanity, the
service that keeps the website's content. An administrator of the Society's Sanity project adds
you to the project, in Sanity's project settings at sanity.io/manage, under **Members**, and Sanity
emails you an invitation. Accept it, then sign in to the Studio with the same account you accepted
it with (Google, GitHub, or an email address and password). Always sign in the same way: Sanity
counts a Google sign-in and an email-and-password sign-in as two different accounts, even with the
same email address.

The administrator picks your role in Sanity when they add you:

- **Editor**: edits and publishes everything in the Studio. Editors get this one.
- **Administrator**: everything an editor can do, plus Sanity's project settings: adding and
  removing people, and their roles.
- **Viewer**: looks, and can leave comments, but can't change anything.

If the Society's Sanity plan is a paid one, every administrator and editor counts as a paid seat;
viewers don't. To take someone's access away, an administrator removes them under **Members**.

The Studio sign-in only opens the Studio. Editors also need the **Editor** role on the website,
which an administrator gives on the [Roles](roles.md) screen: it opens the members-only files and
the monthly digest, lets the Studio list the Zeffy ticket sales, and brings an email for each gig a
member sends, and when a venue's director sends events.

## Drafts save themselves

Everything you type is saved straight away as a **draft**. Website visitors don't see drafts, so you
can stop halfway and come back later.

When it's ready, press **Publish**, and the change goes live on the website within a minute. If a
page still shows the old version, reload it after a minute.

A change to a menu, the footer or the details on the Contact page usually takes 15 minutes, and can
take half an hour. If a page still shows the old version after that, reload it once more. To have it
there at once, keep any page of the website open in another tab while you publish.

## Who can see it

Pages, events and blog posts each have a **Who can see this?** setting:

- **Everyone**: anyone on the internet.
- **Members only, any level**: signed-in members whose membership hasn't expired.
- **Only some membership levels**: tick the levels that can see it (Individual, Artist, Sponsor).

![The Who can see this page? setting, with Only some membership levels chosen and Artist and Sponsor ticked](images/studio-who-can-see.png)

The Studio may warn that something was saved for a level the Society no longer has. The website
counts Band as Artist and Business as Sponsor, so it still works, and you can still publish. To clear
the warning, tick the levels again. If the ticks already look right, untick one and tick it again.

Visitors who can't see something get a prompt to sign in or join instead. They still see a page's
title and intro, a post's headline and an event's title and date. Members-only content is kept in
a part of the Studio that the public can't read, so locking an item really does keep it private.

Photos are the exception: anyone who has a photo's web address can open it, even from a
members-only post. Don't put anything private in a photo.

Files are the same: never upload a private file to the Studio. Put files only members may download
on the website's Members-only files screen, then add them to a page, post or event under
**Members-only files** (see [Members-only files](members-only-files.md)).

## Photos and alt text

Every photo needs **alt text**: a few words that describe it for people who can't see it, for
example "Band performing on stage under warm lights". Screen readers read it aloud. The Studio
won't publish a photo without it.

Most photos also have a focal point: drag the circle onto the important part (a face, the stage),
and the photo crops around it on phones, cards and banners.

## Pages everyone can use

The website is built so that people who use a screen reader, the keyboard or large text can use it.
What you write keeps it that way:

- **Headings:** use **Heading**, then **Subheading** under it, for sections. Don't use bold text in
  place of a heading: screen-reader users jump from heading to heading.
- **Links:** give each link words that say where it goes, such as "the festival lineup", not "click
  here".
- **Posters and flyers:** don't put words only in a picture. Write the date, time and place in the
  text too.
- **Videos:** turn on captions where the video site offers them.

## Previewing your changes

Open **Presentation** at the top of the Studio to see the website, with your drafts, next to the
editing form. The preview updates as you type. Click a piece of text in the preview to jump to the
field it comes from.

![Presentation: an event's page on the website, on the left, next to the event's form](images/studio-presentation.png)

## Sharing a preview

To show unpublished changes to someone who doesn't use the Studio, such as a band, a sponsor or a
board member:

1. In **Presentation**, open the page you want to show.
2. Select the share button above the preview (**Share this preview**).
3. Turn on **Share this preview with anyone who has the link**.
4. Select **Copy preview link**, then send the link to them.

![The share menu above the preview: the Share this preview switch, still off, and Copy preview link below](images/studio-share-preview.png)

The person who opens the link sees the website with all current drafts, not only that page, under a
dark blue banner: "You're viewing a preview that includes unpublished changes". The banner's **Exit
preview** button takes them back to the published website. A preview never unlocks members-only
pages.

The link keeps working until sharing is turned off. Turning sharing off stops anyone new from opening
it, and turning it on again creates a new link. People who already opened the link keep seeing
drafts until they select **Exit preview** or close their browser, or until the website's next update.
If someone must stop seeing drafts now, ask them to select **Exit preview**.
