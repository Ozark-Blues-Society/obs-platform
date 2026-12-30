# Pages

Pages are the website's standalone pages, such as About & Volunteer, a band spotlight or the venue
directory. Events, blog posts and sponsors have their own sections in the Studio. Open **Pages**
and select **+** (Create) to add one.

## The basics

- **Page title**: the main heading. Browser tabs and search results show it too.
- **Intro** (optional): a sentence under the title, in the blue band at the top of the page.
  Search engines and link previews show it too, as the page's description. Everyone sees it, like
  the title, even on a members-only page, so keep anything private out of it. A page that starts
  with a **Hero photo and headline** block opens with the hero instead, so the intro doesn't show
  there, but it still describes the page in search results.
- **Web address**: press **Generate** to make it from the title. The page lives at
  `/<web address>`, for example `/about-and-volunteer`. Use lowercase letters, numbers and
  hyphens. A few addresses belong to other parts of the site (such as `events`, `blog` or
  `studio`), and the Studio tells you if you pick one. Changing the address later breaks links
  people have saved, so settle it before you share the page.
- **Template**: the page's layout. Each one suits a different set of blocks (see
  [Page blocks](#page-blocks)):
  - **Standard page** suits most pages: text, photos and perhaps a button.
  - **Directory** is for lists, such as the venue directory: some text, then a table. Tables on a
    Directory page get a search box that filters the rows as people type.
  - **Band Spotlight** is for band and musician profiles. Start it with a **Hero photo and
    headline** block holding the band's name: the site shows "Band Spotlight" above it. Then the
    story or Q&A as text, a pull quote, a video or Bandcamp player, and upcoming events.
  - **Promo Feature** is for campaigns, such as a call for bands: a hero with the headline and a
    button, the details as text, another button and the sponsor logos.
- **Who can see this page?**: see [Who can see it](content-studio.md#who-can-see-it).
- **Show in menu**: where a link to the page appears. **Main menu** puts it in the top menu.
  **Main menu, under Events**, **Main menu, under About** and **Main menu, under Member Resources**
  put it inside that part of the top menu. **Footer** puts it with the links at the bottom of every
  page. Leave it on **Don't add to a menu** for pages you link to from somewhere else, such as a
  button.
- **Position in menu** (shown once the page is in a menu): pages in the same menu are listed from
  the lowest number up. Pages without a number come after them, in alphabetical order of title.
  Use 1, 2, 3 and so on; leaving gaps (10, 20, 30) makes it easier to fit a page in between later.

### How the menus work

The top menu always has **Events**, **Artist Directory**, **Classifieds**, **Sponsors** and
**Donate**. (**Blog** comes back after Events when the blog does: it's hidden for now, see
[Blog posts](blog-posts.md).) Pages on **Main menu** appear after Sponsors. **About** and **Member Resources** appear only once a page is
in them: on a computer they open a short list when clicked, and on a phone the **Menu** button shows
everything. Putting a page under **Events** adds it to a list that also links to the events calendar.

Members-only pages show in the menu for everyone, as in the approved design: a visitor who opens
one sees its title, its intro and a prompt to sign in or join, not its content.

Links to things that aren't pages in the Studio, such as another website, are added in [Site
settings](site-settings.md). In each menu they come after the pages.

## Page blocks

A page is a list of blocks, top to bottom. Select **Add item** to add one, drag the handle to move
it, and use its menu to remove it. Each block keeps the Society's design, so you fill in words and
photos and the layout looks after itself.

![The Page blocks list of a page: a Text block, a Pull quote, a Table and an Upcoming events block, each with a handle to drag it and a menu, and Add item below](images/studio-page-blocks.png)

The first block decides how the page opens. A **Hero photo and headline** block there takes the
place of the blue band, and its headline becomes the page's main heading. With any other block
first, the page opens with the blue band holding the title and intro.

A block that isn't finished, such as a photo block without its photo, doesn't show on the website
until it is, and neither does a button whose page, post or event isn't published.

| Block                          | What it shows                                                                                                              |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| Hero photo and headline        | A wide photo with a big headline, a line of text and an optional button.                                                   |
| Text                           | Formatted text, written in the Studio or pasted from Word or Google Docs. It can hold photos and videos too.               |
| Photo                          | One photo with an optional caption.                                                                                        |
| Video or Bandcamp player       | A YouTube or Vimeo video, or a Bandcamp player (see below).                                                                |
| Upcoming events (fills itself) | The next events from the calendar, soonest first. A repeating event shows once, at its next date. Choose how many.         |
| Sponsor logos (fills itself)   | Current sponsors' logos. Leave **Which sponsors** empty for all of them, or pick some, such as an event's own sponsors.    |
| Board list (fills itself)      | Everyone in People who is on the board, in their order, with their photo, role and short bio (see below).                  |
| Table                          | A table you type, or the venue directory (see [Events and venues](events-and-venues.md#the-venue-directory)).              |
| Button                         | A button that links to a page, post or event in the Studio, or to a web address.                                           |
| Pull quote                     | A highlighted quote with the name of who said it.                                                                          |
| Form                           | A form people fill in on the website. Today that's the volunteer sign-up (see [The volunteer form](#the-volunteer-form)).  |

**Bandcamp players:** on the album's Bandcamp page, choose **Share / Embed**, pick a player style,
and copy the code. Inside it is a link that starts with `https://bandcamp.com/EmbeddedPlayer/`:
paste just that link into the block.

**Tables you type:** add the column headings first, then add rows. Each row needs one cell for
every column, in the same order as the headings.

**The board list:** put a **Board list (fills itself)** block where the board should show, such as
on the About & Volunteer page, and give it a heading, such as _Board of directors_. It lists
everyone in [People](people.md) who is **On the board**, by their **Order on the board list**, then
by name. While nobody is on the board, the block doesn't show.

**The About page:** the home page shows the first **Text** block and the first **Photo** block of the
page that's chosen as the **About page** in [Site settings](site-settings.md#the-home-page). A change
to either one shows on the home page too.

### The volunteer form

A **Form** block set to the volunteer sign-up shows the form from the approved design. Visitors give
their name and email address, tick the ways they can help, and can add a note. Each sign-up goes by
email to the volunteer coordinator, and replying to that email writes to the volunteer.

- **Heading** and **Introduction** (both optional) show above the form.
- **Ways to help** are the tick boxes, one per line, such as _Door / merch table at shows_: up to
  12, each up to 80 characters. Leave it empty for a form without tick boxes.
- **Where sign-ups go** is set in [Site settings](site-settings.md), on its **Volunteer sign-ups**
  tab: the volunteer coordinator's email address, or a shared Society one. Visitors never see it.
  Until it's filled in and published, the page shows a placeholder where the form goes, saying
  that online sign-up opens soon.

The website keeps no copy of a sign-up: the coordinator's email is the only one, so file those
emails where they can be found again. The email says that nobody has checked the volunteer's
address, and shows any links they wrote as plain text.

Against spam, the form doesn't send:

- a sign-up sent within 3 seconds of the page appearing (people take longer): the visitor is asked
  to check their details and send them again;
- more than 2 sign-ups a day from one email address, 10 from one internet connection, or 30 for the
  whole website. The form tells the visitor why it didn't send theirs;
- anything that fills in a field people never see, which only scripts do. The script is told its
  sign-up went.

## Pages built into the website

A few pages aren't in the Studio's list of pages, because the website makes them itself. Their
addresses belong to them, so a page in the Studio can't use them. The footer of every page links to
the first three.

- **Contact** (`/contact`): the Society's email address, phone number and mailing address, and its
  social links. They come from **Site settings**, the same ones the footer shows (see
  [Site settings](site-settings.md#the-contact-page)). Every email the website sends points people
  here, since nobody reads replies to those emails.
- **Privacy policy** (`/privacy`) and **Terms of use** (`/terms`): the Society's own wording. Two
  parts of the terms, the refunds and "No guarantees", are marked **For client review** in brackets
  until the Society's lawyer has checked them. The text is part of the website itself, not the
  Studio, so changing it means changing the website's code. The one exception is the email address
  in the privacy policy, which comes from **Site settings**; while that's empty, the policy points
  to the Contact page instead.
- **Page not found**: what visitors see at an address with no page, such as a mistyped address,
  a page that was unpublished or a link to the Society's old website. It offers links to the home
  page, the calendar, Membership and Contact, and to the blog once it's back.
