# Pages

Pages are the website's standalone pages, such as About & Volunteer, a band spotlight or the venue
directory. Events, blog posts and sponsors have their own sections in the Studio. Open **Pages**
and select **+** (Create) to add one.

## The basics

- **Page title**: the main heading. Browser tabs and search results show it too.
- **Intro** (optional): a sentence under the title, in the blue band at the top of the page.
  Everyone sees it, like the title, even on a members-only page, so keep anything private out of
  it. A page that starts with a **Hero photo and headline** block opens with the hero instead, so
  the intro doesn't show there.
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

The top menu always has **Events**, **Blog**, **Sponsors** and **Donate**. Pages on **Main menu**
appear after Sponsors. **About** and **Member Resources** appear only once a page is in them: on a
computer they open a short list when clicked, and on a phone the **Menu** button shows everything.
Putting a page under **Events** adds it to a list that also links to the events calendar.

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
| Table                          | A table you type, or the venue directory (see [Events and venues](events-and-venues.md#the-venue-directory)).              |
| Button                         | A button that links to a page, post or event in the Studio, or to a web address.                                           |
| Pull quote                     | A highlighted quote with the name of who said it.                                                                          |
| Form                           | A form people fill in on the website. Today that's the volunteer sign-up, which goes to the volunteer coordinator.         |

**Bandcamp players:** on the album's Bandcamp page, choose **Share / Embed**, pick a player style,
and copy the code. Inside it is a link that starts with `https://bandcamp.com/EmbeddedPlayer/`:
paste just that link into the block.

**Tables you type:** add the column headings first, then add rows. Each row needs one cell for
every column, in the same order as the headings.
