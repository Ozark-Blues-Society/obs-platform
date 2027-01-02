# Site settings

**Site settings** is a single document for things that appear across the whole website. It's at
the bottom of the Studio's list. There is only ever one, so it can't be duplicated or deleted.

![Site settings in the Content Studio, on its Membership tab: the tabs All fields, Home page, Footer, Social links, Membership, Donate page, Member perks, Menus and Volunteer sign-ups, and the membership benefits table, one row per benefit with the levels that get it](images/studio-site-settings.png)

Its tabs:

- **Home page**: the words and the photo at the top of the home page, the page its About section
  shows, and the sentence in its membership band. See [The home page](#the-home-page) below.
- **Footer**: a sentence about the Society, the mailing address, and the public email address and
  phone number shown at the bottom of every page and on the Contact page. The privacy policy gives
  the email address too: people write there to ask for their information, or to have it corrected or
  deleted, and the Society has 90 days to comply. So use an address somebody reads.
- **Social links**: the Society's pages on Facebook, Instagram, YouTube and so on, in the order
  the footer shows them. Each link starts with `https://`.
- **Membership**: two things for the Membership Benefits & Join page, and who sends the renewal
  reminders.
  - **Membership benefits**: the benefits table. Each row is one benefit, with a tick for every
    membership level that gets it. It starts out as the table the board approved. Prices aren't set
    here: see [How members join and renew](joining.md#where-the-settings-are). Members also see the
    benefits of their own level on My Account, and a new member's welcome email lists them too.
  - **Zeffy membership form**: the address of the Society's membership form on Zeffy, which the
    page's Join buttons open. Copy it from the form's **Share** button in Zeffy. Until it's filled
    in, the page shows a placeholder instead of the Join buttons. See
    [How members join and renew](joining.md).
  - **Zeffy sponsor form**: the address of the Society's sponsor form on Zeffy, sponsors' own
    form with a rate for each sponsor tier. The Sponsor card's Join button opens it. Copy it the
    same way. Until it's filled in, the Sponsor card shows a placeholder instead of its button.
  - **Zeffy sends renewal reminders**: who reminds members to renew, the website or Zeffy, whose
    membership form has renewal reminders of its own. Never both: while this is off, the website
    emails each member 30 days and 7 days before their membership ends (members on auto-renew are
    told it renews by itself), and Zeffy's reminders must be off. Turn it on only while Zeffy's are
    on: the website then sends neither email. The note 14 days after a membership ends goes out
    either way. If the switch sits in the middle, it has never been set, which counts as off. See
    [When Zeffy sends the reminders instead](membership-emails.md#when-zeffy-sends-the-reminders-instead).
- **Donate page**: the words on the Donate page, the address of the Society's donation form on
  Zeffy, which the page shows, and a PayPal link for people who prefer it. See
  [The Donate page](#the-donate-page) below.
- **Member perks**: the codes members use for their perks, such as the merchandise discount. See
  [Member perk codes](#member-perk-codes) below.
- **Menus**: menu links to things that aren't pages in the Studio, such as another website. Give
  each a label, where it goes (a web address, or a part of this site such as `/events`) and which
  menu it belongs in. Pages add themselves to menus with their own **Show in menu** setting (see
  [Pages](pages.md#how-the-menus-work)). In each menu these links come after the pages, in the
  order you list them here; drag them to reorder.
- **Volunteer sign-ups**: the **Volunteer coordinator's email**, where the volunteer form sends each
  sign-up. Visitors never see it, and until it's filled in, the form is a placeholder. See
  [The volunteer form](pages.md#the-volunteer-form).

The footer of every page shows the sentence about the Society, the mailing address, the email
address and phone number (both can be tapped on a phone), and a **Stay in touch** list of the
social links. Anything left empty is simply left out.

## The Contact page

The Contact page (`/contact`) shows the Society's email address, phone number and mailing address,
and its social links: the same ones as the footer, so there's nothing more to fill in. Anything left
empty is left out. While the email address, phone number and mailing address are all empty, the page
shows a box marked **Placeholder** in their place, so fill in at least one before launch. Under them
are links to the pages that answer common questions (Membership, My Account, Events, Sponsors and
Donate).

## The home page

Most of the home page fills itself, so nobody has to update it when something is added: the next
events come from the calendar (see [Events and venues](events-and-venues.md#the-home-page)), the
three latest posts from the blog (hidden for now, see [Blog posts](blog-posts.md)), and the sponsors
and the featured sponsor's spotlight from **Sponsors** (see [Sponsors](sponsors.md)). The **Get our
newsletter** box, above the sponsors, has nothing to fill in: it shows once the website is connected
to MailerLite (see [Member groups in MailerLite](mailerlite-groups.md#the-two-lists-people-choose)).

The **Home page** tab holds the rest:

- **Line above the headline**: a few words in small capitals, for example the year the Society
  started.
- **Headline**: the big headline at the top of the page, the first thing visitors read.
- **Introduction**: a sentence or two under the headline.
- **Background photo** (optional): a wide photo of players on stage, shown in its own colors. On a
  computer it fills the right side, beside the headline, and the **Next up** panel covers its lower
  right corner. On a phone it's above the headline. The page's blue fades over it where the words
  are, so they stay readable whatever the photo. It's only decoration, so unlike other photos it
  needs no alt text. Drag the circle onto the players' faces so they stay in view at every size.
- **About page**: the page that tells people about the Society. Under the next events, the home page
  shows that page's **first text** and **first photo**, with the photo's caption and a **More about
  us** button to the rest. So write about the Society once, on the page itself, and the home page
  follows. To keep the home page short, put the main points in the page's first text block and the
  rest in a second one.
  - Only pages that **Everyone** can see are listed.
  - While no page is chosen, the home page shows the sentence about the Society from the **Footer**
    tab. It does the same if the page is limited to members later.
  - The Studio won't unpublish or delete the page while it's chosen here. Choose another one first,
    and publish Site settings.
- **Membership band**: what members get, in a sentence, for the plum band near the bottom of the
  page. It goes under the band's headline, which gives the lowest yearly price ("Membership starts
  at $30 a year."): prices come from the membership levels, not from here (see
  [How members join and renew](joining.md#where-the-settings-are)).

While a field is empty, the Studio shows grey words in it, and the home page shows those words:
the ones the board approved with the design. Without a photo, the top of the page is plain blue.
The **Become a Member**, **See Upcoming Shows** and **Donate** buttons always go to the Membership
page, the calendar and the Donate page.

## The Donate page

The Donate page shows what gifts pay for, beside the Society's donation form. The form is Zeffy's:
Zeffy takes each gift, emails the donor a receipt and keeps the record (see
[The treasurer's guide](treasurer.md)). The suggested amounts, one-time or monthly giving and the
receipts are set on the form in Zeffy, not here.

The **Donate page** tab holds the rest:

- **Introduction**: a sentence under the page's title. While it's empty, the Studio shows grey words
  in it, and the page shows those words.
- **Where your gift goes**: what gifts pay for, beside the form, under the heading "Where it goes".
  For example a sentence or two, then a bulleted list of examples with the amounts in bold
  (**$25** buys a harmonica for a student), and a line on the Society's nonprofit status and
  whether gifts are tax-deductible. It takes paragraphs, bulleted lists, bold, italic and links.
  Until it's filled in, the page shows example words in a box marked **Placeholder**.
- **Zeffy donation form**: the address of the Society's donation form on Zeffy. Copy it from the
  form's **Share** button in Zeffy; it looks like
  `https://www.zeffy.com/en-US/donation-form/your-form-name`. The page shows the form itself, with a
  link under it to open the form on Zeffy. Until the address is filled in, the page shows a
  placeholder where the form goes. The Studio won't take an address that isn't a Zeffy form's, and
  it warns you if the form isn't a donation form: the membership form there would sign donors up as
  members.
- **PayPal donation link** (optional): the Society's donation link from PayPal. Once it's filled in,
  the page shows "Prefer PayPal? Give with PayPal" under the form. While it's empty, the page
  doesn't mention PayPal.
  - Copy the link PayPal gives you to share, not the address of the page where you made the button.
    It looks like `https://www.paypal.com/donate/?hosted_button_id=your-button-id`. The Studio takes
    only PayPal addresses that start with `https://`.
  - After you publish, select the link on the Donate page once, to check that it opens the Society's
    own donation page.
  - The Zeffy form stays the main way to give, because Zeffy charges no fees. Gifts through PayPal
    aren't in Zeffy's records: see
    [Where each payment ends up](treasurer.md#where-each-payment-ends-up).

## Member perk codes

Some member benefits are handled in person rather than on the website: the merchandise discount,
VIP drawings and giveaways, ticket pre-sales, and the Sponsor discount on paid Society events. For
these, members show or give a perk code, which they find on their **My Account** page.

Each perk code has:

- **Name**: what the code is, for example _Member discount code_ or _Sponsor discount code_.
- **Code**: the code itself, for example _BLUES-MBR-26_. Up to 40 characters.
- **How to use it** (optional): where it works and what it gets, for example _15% off Society
  merchandise at the merch table (not bulk orders)_.
- **Levels that get it**: tick every membership level that gets the code. The board's rules: every
  member gets the member code, and Sponsor members also get the Sponsor code (board decisions §5).

If a code gets a discount on something paid through Zeffy, such as event tickets, create the same
code in Zeffy as well. Zeffy is what applies the discount; Site settings only shows the code to
members.

The codes are for members only. A code shows on My Account to members at the levels ticked, while
their membership is active, and nowhere else on the website. When a membership ends, its codes
disappear from that member's page until they renew.

To change a code, for example at the start of a new year, edit it and press **Publish**. Members see
the new code the next time they open My Account. Tell whoever checks codes at the merch table and
the door when a code changes.

Changes go live when you press **Publish**, like everything else in the Studio.
