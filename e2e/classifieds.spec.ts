import { randomBytes, randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test, type APIRequestContext, type Page, type TestInfo } from "@playwright/test";
import { addListings, type ListingFixture } from "./support/listings";
import { MAILPIT_URL, clearInbox, emailsTo } from "./support/mailpit";
import { FIXTURE_PASSWORD, supabaseHeaders } from "./support/member-files";
import { phonePhoto } from "./support/photos";
import { clientAs, secretKey, SUPABASE_URL } from "./support/supabase-auth";
import { giveRole } from "./support/supabase-roles";

// The classifieds (backlog K-3) against the local Supabase stack and Mailpit: the live listings by
// category, a listing's page, and writing to its poster, whose address stays private. Everyone sees
// Musicians Wanted / Available and Gear, and only active members see Member Connect (decision 0041).
// Posting needs an active membership (board-decisions §7). Whoever sees a listing can write to its
// poster (decision 0009), or sees the number of one who asked for calls (decision 0025).
//
// The list's checks use the seeded fixture listings (scripts/fixtures/listings.mts). Every other
// test makes the members and the live listing it needs, and deletes them afterwards (with their
// listings and messages). The addresses carry the browser project's name, so the desktop and phone
// runs never share a member.

const ADDRESS_PREFIX = "classifieds.";
const PASSWORD = "classifieds-e2e-only";
const ADMINISTRATOR = { admin: "avery.collins@example.com", password: FIXTURE_PASSWORD };
const POSTER_PHONE = "(479) 555-0142";
/** How long after the page appears a message may go (MIN_SECONDS_TO_SEND), plus a margin. */
const WRITING_TIME_MS = 3_300;
const MEMBER_CONNECT = "/classifieds?category=member-connect";
/** Two of the seed's listings: one live in Member Connect, and one waiting for a moderator. */
const POSTER_CREW = {
  title: "Poster crew for the Winter Blues Revue",
  path: "/classifieds/00000000-0000-4000-8200-000000000008",
};
const PENDING_PATH = "/classifieds/00000000-0000-4000-8200-000000000004";
/** A 1x1 PNG. */
const PHOTO = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

type TestMember = { id: string; email: string; password: string };
type TestListing = { id: string; title: string; path: string };

function adminClient(): SupabaseClient {
  return createClient(SUPABASE_URL, secretKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Deletes the members whose address starts with `prefix`, with their listings and messages. */
async function deleteMembers(admin: SupabaseClient, prefix: string) {
  const { data, error } = await admin.from("profiles").select("id").like("email", `${prefix}%`);
  expect(error).toBeNull();
  for (const { id } of data ?? []) {
    const { error: deleteError } = await admin.auth.admin.deleteUser(id);
    expect(deleteError).toBeNull();
  }
}

/** A new member with a year of Artist membership, the phone number above and these names. */
async function addMember(
  admin: SupabaseClient,
  prefix: string,
  name: { first_name: string; last_name: string },
): Promise<TestMember> {
  const email = `${prefix}${randomBytes(4).toString("hex")}@example.com`;
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
    user_metadata: name,
  });
  expect(error).toBeNull();
  const id = data.user!.id;
  // The sign-up trigger has made the profile.
  const { error: updateError } = await admin
    .from("profiles")
    .update({
      level: "artist",
      expires_at: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString(),
      phone: POSTER_PHONE,
    })
    .eq("id", id);
  expect(updateError).toBeNull();
  return { id, email, password: PASSWORD };
}

/** A live listing by `poster`: submitted, then approved, as a moderator would. */
async function addLiveListing(
  admin: SupabaseClient,
  poster: TestMember,
  listing: ListingFixture,
): Promise<TestListing> {
  const [id] = await addListings(admin, poster, [{ ...listing, status: "live" }]);
  return { id, title: listing.title, path: `/classifieds/${id}` };
}

/** Uploads `count` copies of a photo to `poster`'s folder, for a listing's photo_paths. */
async function uploadPhotos(
  poster: TestMember,
  count: number,
  { photo, contentType }: { photo: Buffer; contentType: string },
): Promise<string[]> {
  const bucket = (await clientAs(poster.email, poster.password)).storage.from("listing-photos");
  const paths = Array.from(
    { length: count },
    () => `${poster.id}/${randomUUID()}.${contentType === "image/png" ? "png" : "jpg"}`,
  );
  for (const path of paths) {
    const { error } = await bucket.upload(path, photo, { contentType });
    expect(error, "uploading a photo").toBeNull();
  }
  return paths;
}

/**
 * Runs `body` with a poster (Lou Tate) and a sender (Jo Ames), both active members, and deletes
 * them afterwards, with any an earlier run of the same test left behind.
 */
async function withMembers(
  testInfo: TestInfo,
  name: string,
  body: (members: {
    admin: SupabaseClient;
    poster: TestMember;
    sender: TestMember;
  }) => Promise<void>,
) {
  const admin = adminClient();
  const prefix = `${ADDRESS_PREFIX}${testInfo.project.name}.${name}.`;
  await deleteMembers(admin, prefix);
  try {
    const poster = await addMember(admin, `${prefix}poster.`, {
      first_name: "Lou",
      last_name: "Tate",
    });
    const sender = await addMember(admin, `${prefix}sender.`, {
      first_name: "Jo",
      last_name: "Ames",
    });
    await body({ admin, poster, sender });
  } finally {
    await deleteMembers(admin, prefix);
  }
}

async function signIn(page: Page, email: string, next: string) {
  await page.goto(`/sign-in?next=${encodeURIComponent(next)}`);
  const form = page.getByRole("region", { name: "Sign in with a password" });
  await form.getByLabel("Email address").fill(email);
  await form.getByLabel("Password").fill(PASSWORD);
  await form.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(new RegExp(`${next}$`));
}

/** Everything the server sends for a page: its HTML, and the RSC payload a navigation fetches. */
async function everythingSent(request: APIRequestContext, path: string): Promise<string> {
  const html = await request.get(path);
  const rsc = await request.get(path, { headers: { RSC: "1" } });
  expect(html.status()).toBe(200);
  expect(rsc.status()).toBe(200);
  return `${await html.text()}\n${await rsc.text()}`;
}

/** The page fits the screen: nothing makes it scroll sideways (the phone project is 390px). */
async function expectNoSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, "pixels the page is wider than the screen").toBeLessThanOrEqual(0);
}

const cardTitles = (page: Page) =>
  page.getByRole("main").getByRole("article").getByRole("heading", { level: 2 });

test("visitors see the live listings by category, and nothing pending, rejected or expired", async ({
  page,
}) => {
  await page.goto("/classifieds");
  await expect(page.getByRole("heading", { level: 1, name: "Musician Classifieds" })).toBeVisible();
  await expect(cardTitles(page).filter({ hasText: "Bass player needed" })).toHaveText(
    "Bass player needed for a Chicago-style blues band",
  );
  await expect(
    page.getByRole("link", { name: "Contact Dale R. about “Bass player needed" }),
  ).toBeVisible();
  // Waiting for a moderator, rejected, and past its 60 days.
  for (const hidden of ["Harmonica set", "CHEAP SUNGLASSES", "Vintage Silvertone"]) {
    await expect(page.getByText(hidden)).toHaveCount(0);
  }

  const categories = page.getByRole("navigation", { name: "Classifieds categories" });
  await expect(categories.getByRole("link", { name: "All" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await categories.getByRole("link", { name: "Gear" }).click();
  await expect(page).toHaveURL(/\/classifieds\?category=gear$/);
  await expect(categories.getByRole("link", { name: "Gear" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(page.getByRole("main").getByRole("status")).toHaveText(/^\d+ Gear listings?\.$/);
  await expect(cardTitles(page).filter({ hasText: "Tweed-style" })).toHaveText(
    "Tweed-style 1x12 tube amp, 15 W — $650",
  );
  await expect(page.getByText("Bass player needed")).toHaveCount(0);
  await expect(page).toHaveTitle("Gear · Classifieds · Ozark Blues Society");
});

test("a visitor's Post a listing asks them to sign in or join", async ({ page }) => {
  await page.goto("/classifieds");
  const post = page.getByRole("link", { name: "Post a listing" });
  await post.click();
  const dialog = page.getByRole("dialog", { name: "Posting is a member benefit" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("link", { name: "Sign in" })).toHaveAttribute(
    "href",
    "/sign-in?next=%2Faccount%2Flistings%2Fnew",
  );
  await expect(dialog.getByRole("link", { name: "Join" })).toHaveAttribute("href", "/join");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(post).toBeFocused();
});

test("an address with no listing for a visitor is a page not found, the same for each", async ({
  page,
  request,
}) => {
  // A listing waiting for a moderator, a live one in Member Connect, then something that isn't a
  // listing's id at all. Nothing on the page tells them apart, so nothing says which one is there.
  const pages: string[] = [];
  for (const path of [PENDING_PATH, POSTER_CREW.path, "/classifieds/amp"]) {
    await page.goto(path);
    const main = page.getByRole("main");
    await expect(main.getByText("This page could not be found.")).toBeVisible();
    await expect(main.getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      `/sign-in?next=${encodeURIComponent(path)}`,
    );
    await expect(page).toHaveTitle("Page not found · Ozark Blues Society");
    pages.push(await main.innerText());
    expect(await (await request.get(path)).text()).toContain(
      '<meta name="robots" content="noindex"/>',
    );
  }
  expect(new Set(pages).size).toBe(1);
});

/** Waits until a message may go: a few seconds after the page appeared at `shownAt`. */
async function waitToSend(page: Page, shownAt: number) {
  const wait = WRITING_TIME_MS - (Date.now() - shownAt);
  if (wait > 0) await page.waitForTimeout(wait);
}

test.describe("a listing's page", () => {
  test("shows a visitor the listing and the form, but never the poster's address", async ({
    page,
    request,
  }, testInfo) => {
    await withMembers(testInfo, "visitor", async ({ admin, poster }) => {
      const listing = await addLiveListing(admin, poster, {
        category: "gear",
        title: "E2E chromatic harmonica",
        body: "Seven keys.\nLightly used.",
        price: 120,
      });
      await page.goto(listing.path);
      const main = page.getByRole("main");
      await expect(main.getByRole("heading", { level: 1 })).toHaveText(listing.title);
      await expect(main).toContainText("$120");
      await expect(main).toContainText("Posted by Lou T. on");
      await expect(page).toHaveTitle(`${listing.title} · Classifieds · Ozark Blues Society`);

      const contact = main.getByRole("region", { name: "Contact the poster" });
      await expect(contact.getByRole("textbox", { name: "Your name" })).toHaveValue("");
      await expect(contact.getByRole("textbox", { name: "Your message to Lou T." })).toBeVisible();

      const sent = await everythingSent(request, listing.path);
      expect(sent).toContain(listing.title);
      expect(sent).not.toContain(poster.email);
      expect(sent).not.toContain(POSTER_PHONE);
    });
  });

  test("a card's Contact button leads to the form, which stays in view as the photos load", async ({
    page,
  }, testInfo) => {
    await withMembers(testInfo, "contact", async ({ admin, poster }) => {
      const upright = { photo: await phonePhoto(page), contentType: "image/jpeg" };
      const listing = await addLiveListing(admin, poster, {
        category: "gear",
        title: `E2E long listing ${testInfo.project.name}`,
        body: "Played every weekend since 1998. ".repeat(60),
        photo_paths: await uploadPhotos(poster, 3, upright),
      });
      // The photos come only once the page has gone to the form.
      const { promise: photosMayCome, resolve: letPhotosCome } = Promise.withResolvers<void>();
      await page.route("**/storage/v1/object/sign/listing-photos/**", async (route) => {
        await photosMayCome;
        await route.continue();
      });

      await page.goto("/classifieds");
      // As in Safari before version 27, the browser doesn't keep what's in view in place itself
      // when something above it grows.
      await page.addStyleTag({ content: "html { overflow-anchor: none }" });
      const button = page.getByRole("link", { name: `Contact Lou T. about “${listing.title}”` });
      await button.scrollIntoViewIfNeeded();
      const scrolled = () => page.evaluate(() => window.scrollY);
      const placeOnTheList = await scrolled();
      await button.click();
      await expect(page).toHaveURL(`${listing.path}#contact`);

      const main = page.getByRole("main");
      const heading = main.getByRole("heading", { name: "Contact the poster" });
      const expectTheFormInView = async () => {
        await expect(heading).toBeInViewport({ ratio: 1 });
        if (page.viewportSize()!.width < 1024) {
          // Below the listing: at the top of the window, with the form under it.
          await expect
            .poll(() => heading.evaluate((it) => it.getBoundingClientRect().top))
            .toBeLessThan(100);
        } else {
          // Beside the listing, whose title stays where it was.
          await expect(main.getByRole("heading", { level: 1 })).toBeInViewport({ ratio: 1 });
          expect(await scrolled()).toBe(0);
        }
      };
      await expectTheFormInView();
      letPhotosCome();
      const photos = main.getByRole("article").getByRole("img");
      await expect(photos).toHaveCount(3);
      for (const photo of await photos.all()) {
        await expect
          .poll(() => photo.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth))
          .toBeGreaterThan(1);
      }
      await expectTheFormInView();

      await page.goBack();
      await expect(button).toBeInViewport();
      await expect.poll(scrolled).toBe(placeOnTheList);

      // Someone who opens the form's own address gets there too.
      await page.goto(`${listing.path}#contact`);
      await expectTheFormInView();
    });
  });

  test("a visitor writes to the poster, who gets it by email and replies to the visitor", async ({
    page,
  }, testInfo) => {
    await withMembers(testInfo, "message", async ({ admin, poster }) => {
      const listing = await addLiveListing(admin, poster, {
        category: "musicians_wanted",
        title: "E2E bass player wanted",
        body: "Gigging twice a month.",
      });
      await clearInbox(page.request, poster.email);
      // The Server Function's answers, which mustn't hold the poster's address.
      const answers: Promise<string>[] = [];
      page.on("response", (response) => {
        const { pathname } = new URL(response.url());
        if (response.request().method() === "POST" && pathname === listing.path) {
          answers.push(response.text());
        }
      });

      await page.goto(listing.path);
      const shownAt = Date.now();
      const contact = page.getByRole("region", { name: "Contact the poster" });
      const send = contact.getByRole("button", { name: "Send message" });
      await send.click();
      await expect(contact.getByRole("textbox", { name: "Your name" })).toHaveAccessibleDescription(
        "Give your name, so the poster knows who wrote.",
      );

      const visitor = `${ADDRESS_PREFIX}${testInfo.project.name}.visitor.${randomBytes(4).toString("hex")}@example.com`;
      const words = `Still looking? I play upright and electric. (${randomBytes(3).toString("hex")})`;
      await contact.getByRole("textbox", { name: "Your name" }).fill("Jo Ames");
      await contact.getByRole("textbox", { name: "Your email address" }).fill(visitor);
      const message = contact.getByRole("textbox", { name: "Your message to Lou T." });
      await message.fill(`${words}\nMy demos: https://music.example.com/jo`);
      await waitToSend(page, shownAt);
      await send.click();
      await expect(contact.getByRole("status")).toHaveText(
        `Message sent. Lou T. can reply to you at ${visitor}.`,
      );
      await expect(message).toHaveValue("");

      await expect
        .poll(async () => (await emailsTo(page.request, poster.email)).length, {
          message: `the message to ${poster.email}`,
          timeout: 15_000,
        })
        .toBe(1);
      const [summary] = await emailsTo(page.request, poster.email);
      expect(summary.Subject).toBe(`A message about your listing “${listing.title}”`);
      const email = (await (
        await page.request.get(`${MAILPIT_URL}/api/v1/message/${summary.ID}`)
      ).json()) as {
        From: { Name: string };
        ReplyTo: { Address: string }[];
        Text: string;
        HTML: string;
      };
      expect(email.From.Name).toBe("Ozark Blues Society");
      expect(email.ReplyTo.map((each) => each.Address)).toEqual([visitor]);
      expect(email.Text).toContain(words);
      expect(email.Text).toContain("We haven't checked that this address belongs to Jo Ames");
      // The link in the message is text, not a link.
      expect(email.HTML).not.toContain('href="https://music.example.com');
      expect(email.Text.replaceAll(String.fromCodePoint(0x2060), "")).toContain(
        "My demos: https://music.example.com/jo",
      );

      expect(answers).toHaveLength(2);
      expect((await Promise.all(answers)).join("\n")).not.toContain(poster.email);
    });
  });

  test("fills in a signed-in member's name and address", async ({ page }, testInfo) => {
    await withMembers(testInfo, "member", async ({ admin, poster, sender }) => {
      const listing = await addLiveListing(admin, poster, {
        category: "gear",
        title: "E2E tour posters",
        body: "Signed.",
      });
      await signIn(page, sender.email, listing.path);
      const contact = page.getByRole("region", { name: "Contact the poster" });
      await expect(contact.getByRole("textbox", { name: "Your name" })).toHaveValue("Jo Ames");
      await expect(contact.getByRole("textbox", { name: "Your email address" })).toHaveValue(
        sender.email,
      );
    });
  });

  test("sends nothing for what fills in the hidden field, though it says the message went", async ({
    page,
  }, testInfo) => {
    await withMembers(testInfo, "trap", async ({ admin, poster }) => {
      const listing = await addLiveListing(admin, poster, {
        category: "gear",
        title: "E2E cajon",
        body: "Barely used.",
      });
      await clearInbox(page.request, poster.email);
      await page.goto(listing.path);
      const shownAt = Date.now();
      const contact = page.getByRole("region", { name: "Contact the poster" });
      await contact.getByRole("textbox", { name: "Your name" }).fill("Spam Bot");
      await contact.getByRole("textbox", { name: "Your email address" }).fill("bot@example.com");
      await contact.getByRole("textbox", { name: /^Your message/ }).fill("Cheap sunglasses!");
      await page.locator('input[name="website"]').fill("https://spam.example", { force: true });
      await waitToSend(page, shownAt);
      await contact.getByRole("button", { name: "Send message" }).click();
      await expect(contact.getByRole("status")).toHaveText(/^Message sent\./);

      const { data, error } = await admin
        .from("listing_messages")
        .select("id")
        .eq("listing_id", listing.id);
      expect(error).toBeNull();
      expect(data).toEqual([]);
      expect(await emailsTo(page.request, poster.email)).toEqual([]);
    });
  });

  test("a poster who asked for calls shows everyone the number, signed in or not, and no form", async ({
    page,
    request,
  }, testInfo) => {
    await withMembers(testInfo, "phone", async ({ admin, poster, sender }) => {
      const listing = await addLiveListing(admin, poster, {
        category: "musicians_wanted",
        title: "E2E drummer available",
        body: "Weekends, within two hours' drive.",
        contact_pref: "phone",
      });
      // The number is public (decision 0025); the poster's email address still never shows.
      const sent = await everythingSent(request, listing.path);
      expect(sent).toContain(POSTER_PHONE);
      expect(sent).not.toContain(poster.email);

      const contact = page.getByRole("region", { name: "Contact the poster" });
      const expectTheNumber = async () => {
        await expect(contact).toContainText("Lou T. asked to be contacted by phone:");
        await expect(contact.getByRole("link", { name: POSTER_PHONE })).toHaveAttribute(
          "href",
          "tel:4795550142",
        );
        await expect(contact.getByRole("textbox")).toHaveCount(0);
        await expect(contact.getByRole("link", { name: "Sign in" })).toHaveCount(0);
      };
      await page.goto(listing.path);
      await expectTheNumber();

      await signIn(page, sender.email, listing.path);
      await expectTheNumber();
    });
  });

  test("the poster sees their own listing without a form", async ({ page }, testInfo) => {
    await withMembers(testInfo, "own", async ({ admin, poster }) => {
      const listing = await addLiveListing(admin, poster, {
        category: "member_connect",
        title: "E2E going to the open jam",
        body: "Who else?",
      });
      await signIn(page, poster.email, listing.path);
      const contact = page.getByRole("region", { name: "Contact the poster" });
      await expect(contact).toContainText("This is your listing.");
      await expect(contact.getByRole("textbox")).toHaveCount(0);
    });
  });

  test("long words and links wrap instead of widening the page", async ({ page }, testInfo) => {
    await withMembers(testInfo, "wrap", async ({ admin, poster }) => {
      // A share link from a marketplace: about 150 characters with no space to break at.
      const link = `https://www.example.com/marketplace/item/${"8".repeat(40)}?ref=share&tracking=${"a1b2c3d4".repeat(6)}`;
      const listing = await addLiveListing(admin, poster, {
        category: "musicians_wanted",
        title: `E2E ${testInfo.project.name} ${link.slice(0, 80)}`,
        body: `Details at ${link}`,
      });
      await page.goto("/classifieds?category=musicians-wanted");
      await expect(
        cardTitles(page).filter({ hasText: `E2E ${testInfo.project.name} https` }),
      ).toBeVisible();
      await expectNoSidewaysScroll(page);
      await page.goto(listing.path);
      await expect(page.getByRole("main")).toContainText(link);
      await expectNoSidewaysScroll(page);
    });
  });

  test("a poster's name that is one long word wraps on the list, the page and the queue", async ({
    page,
    request,
  }, testInfo) => {
    await withMembers(testInfo, "long-name", async ({ admin, poster, sender }) => {
      // A first name can be 100 characters, with no space to break at.
      const name = `Maximilian${"o".repeat(50)}`;
      const named = await admin.from("profiles").update({ first_name: name }).eq("id", poster.id);
      expect(named.error).toBeNull();
      const listing = await addLiveListing(admin, poster, {
        category: "gear",
        title: `E2E long name ${testInfo.project.name}`,
        body: "Details.",
      });
      await page.goto("/classifieds?category=gear");
      await expect(
        page.getByRole("main").getByRole("article").filter({ hasText: listing.title }),
      ).toContainText(`Posted by ${name} T.`);
      await expectNoSidewaysScroll(page);
      await page.goto(listing.path);
      const shownAt = Date.now();
      await expect(page.getByRole("main")).toContainText(`Posted by ${name} T.`);
      await expectNoSidewaysScroll(page);
      // The answer after sending names the poster again, in a box with a wrap class of its own.
      const contact = page.getByRole("region", { name: "Contact the poster" });
      await contact.getByRole("textbox", { name: "Your name" }).fill("Jo Ames");
      await contact.getByRole("textbox", { name: "Your email address" }).fill("jo@example.com");
      await contact
        .getByRole("textbox", { name: `Your message to ${name} T.` })
        .fill("Still for sale?");
      await waitToSend(page, shownAt);
      await contact.getByRole("button", { name: "Send message" }).click();
      await expect(contact.getByRole("status")).toHaveText(
        `Message sent. ${name} T. can reply to you at jo@example.com.`,
      );
      await expectNoSidewaysScroll(page);

      // The moderators' queue names the poster of a listing waiting for review. The sender, a
      // member of this test's own, is the moderator.
      const title = `E2E long name, waiting ${testInfo.project.name}`;
      await addListings(admin, poster, [{ category: "gear", title, body: "Details." }]);
      await giveRole(request, ADMINISTRATOR, sender.email, "moderator");
      await signIn(page, sender.email, "/admin/classifieds");
      await expect(page.getByRole("main")).toContainText(`by ${name} T.`);
      await expectNoSidewaysScroll(page);
    });
  });
});

test.describe("Member Connect, for members only (decision 0041)", () => {
  /** A live Member Connect listing with photos, and words of its own in its title and details. */
  async function addConnectListing(admin: SupabaseClient, poster: TestMember, photos = 1) {
    const word = `connect${randomBytes(6).toString("hex")}`;
    const photoPaths = await uploadPhotos(poster, photos, {
      photo: PHOTO,
      contentType: "image/png",
    });
    const listing = await addLiveListing(admin, poster, {
      category: "member_connect",
      title: `E2E buddy for the Delta Night show ${word}`,
      body: `Two seats in the car. ${word}`,
      photo_paths: photoPaths,
    });
    return { ...listing, word, photoPaths };
  }
  type ConnectListing = Awaited<ReturnType<typeof addConnectListing>>;

  /** Ends or removes `member`'s membership: a lapsed member, or someone who never paid. */
  async function setMembership(
    admin: SupabaseClient,
    member: TestMember,
    membership: { level: string | null; expires_at: string | null },
  ) {
    const { error } = await admin.from("profiles").update(membership).eq("id", member.id);
    expect(error).toBeNull();
  }
  const HOUR = 60 * 60 * 1000;
  const ended = () => ({
    level: "individual",
    expires_at: new Date(Date.now() - HOUR).toISOString(),
  });

  /**
   * What Supabase's own APIs give `token`'s member (or a visitor, without one): the Member Connect
   * listings, and for each of the listing's three photos, whether each way to it answers with it.
   */
  async function fromTheApis(request: APIRequestContext, listing: ConnectListing, token?: string) {
    const headers = supabaseHeaders(token);
    const rows = async (params: Record<string, string>) => {
      const response = await request.get(`${SUPABASE_URL}/rest/v1/listings`, { headers, params });
      expect(response.status()).toBe(200);
      return (await response.json()) as { id: string; category: string; title: string }[];
    };
    const byId = await rows({ select: "*", id: `eq.${listing.id}` });
    const byCategory = await rows({ select: "*", category: "eq.member_connect" });
    const everything = await rows({ select: "*" });

    const storage = `${SUPABASE_URL}/storage/v1/object`;
    const [folder] = listing.photoPaths[0].split("/");
    const list = await request.post(`${storage}/list/listing-photos`, {
      headers,
      data: { prefix: folder, limit: 100 },
    });
    expect(list.ok()).toBe(true);
    const listed = ((await list.json()) as { name: string }[]).map(({ name }) => name);
    const photos = [];
    for (const path of listing.photoPaths) {
      const photo = `listing-photos/${path}`;
      const gets = async (way: string) =>
        (await request.get(`${storage}/${way}`, { headers })).ok();
      const data = { expiresIn: 60 };
      photos.push({
        downloads: [
          await gets(photo),
          await gets(`authenticated/${photo}`),
          await gets(`public/${photo}`),
        ],
        signed: (await request.post(`${storage}/sign/${photo}`, { headers, data })).ok(),
        listed: listed.includes(path.split("/")[1]),
      });
    }
    return {
      byId: byId.length,
      byCategory: byCategory.length,
      amongAll: everything.filter((row) => row.category === "member_connect").length,
      publicOnes: everything.length > 0,
      photos,
    };
  }
  const ofThree = <T>(each: T) => [each, each, each];
  const NOTHING = {
    byId: 0,
    byCategory: 0,
    amongAll: 0,
    publicOnes: true,
    photos: ofThree({ downloads: [false, false, false], signed: false, listed: false }),
  };

  /** Every page that could show the listing, as `request`'s viewer gets it from the server. */
  async function expectNoPageShows(request: APIRequestContext, listing: ConnectListing) {
    for (const path of ["/classifieds", MEMBER_CONNECT, listing.path]) {
      const sent = await everythingSent(request, path);
      for (const secret of [listing.word, ...listing.photoPaths, POSTER_CREW.title]) {
        expect(sent, `${path} without ${secret}`).not.toContain(secret);
      }
    }
    const sitemap = await (await request.get("/sitemap.xml")).text();
    expect(sitemap).toContain("<urlset");
    expect(sitemap).not.toContain("/classifieds/");
  }

  test("no page or API shows it to a visitor, a lapsed member or someone who never paid", async ({
    page,
    request,
  }, testInfo) => {
    await withMembers(testInfo, "connect-hidden", async ({ admin, poster, sender }) => {
      const listing = await addConnectListing(admin, poster, 3);
      const tokenOf = async (member: TestMember) =>
        (await (await clientAs(member.email, member.password)).auth.getSession()).data.session!
          .access_token;

      // The same checks find it all for a member, so what they don't find below was there to find.
      const token = await tokenOf(sender);
      expect(await fromTheApis(request, listing, token)).toMatchObject({
        byId: 1,
        publicOnes: true,
        // The bucket is private: no photo is public by address.
        photos: ofThree({ downloads: [true, true, false], signed: true, listed: true }),
      });

      await test.step("a visitor", async () => {
        expect(await fromTheApis(request, listing)).toEqual(NOTHING);
        await expectNoPageShows(request, listing);
        await page.goto("/classifieds");
        await page
          .getByRole("navigation", { name: "Classifieds categories" })
          .getByRole("link", { name: "Member Connect" })
          .click();
        const main = page.getByRole("main");
        await expect(
          main.getByRole("heading", { name: "This category is for members" }),
        ).toBeVisible();
        await expect(cardTitles(page)).toHaveCount(0);
        await expect(main.getByRole("link", { name: "Join now" })).toHaveAttribute("href", "/join");
        await expect(main.getByRole("link", { name: "Sign in" })).toHaveAttribute(
          "href",
          `/sign-in?next=${encodeURIComponent(MEMBER_CONNECT)}`,
        );
        await expectNoSidewaysScroll(page);
      });

      await test.step("a member whose membership has ended", async () => {
        await signIn(page, sender.email, "/account");
        await setMembership(admin, sender, ended());
        // The token from when they were a member, still good for an hour, and a new one.
        for (const each of [token, await tokenOf(sender)]) {
          expect(await fromTheApis(request, listing, each)).toEqual(NOTHING);
        }
        await expectNoPageShows(page.request, listing);
        await page.goto(MEMBER_CONNECT);
        await expect(
          page.getByRole("main").getByRole("heading", { name: "Your membership has ended" }),
        ).toBeVisible();
        await expect(cardTitles(page)).toHaveCount(0);
      });

      await test.step("someone who signed up but never paid", async () => {
        await setMembership(admin, sender, { level: null, expires_at: null });
        expect(await fromTheApis(request, listing, token)).toEqual(NOTHING);
        await expectNoPageShows(page.request, listing);
        await page.goto(MEMBER_CONNECT);
        await expect(page.getByRole("main")).toContainText("Join the Society to see it.");
      });
    });
  });

  test("a member signs in from the listing's address, sees its photos, and finds it on the list", async ({
    page,
  }, testInfo) => {
    await withMembers(testInfo, "connect-member", async ({ admin, poster, sender }) => {
      const listing = await addConnectListing(admin, poster, 3);
      const withOnePhoto = await addConnectListing(admin, poster);
      const main = page.getByRole("main");
      await page.goto(listing.path);
      await main.getByRole("link", { name: "Sign in" }).click();
      const form = page.getByRole("region", { name: "Sign in with a password" });
      await form.getByLabel("Email address").fill(sender.email);
      await form.getByLabel("Password").fill(sender.password);
      await form.getByRole("button", { name: "Sign in" }).click();
      await expect(page).toHaveURL(new RegExp(`${listing.path}$`));
      await expect(main.getByRole("heading", { level: 1 })).toHaveText(listing.title);
      // Each photo itself has come, through its short-lived link: a missing one is 0 pixels wide.
      const expectPhoto = async (name: string) => {
        const photo = main.getByRole("img", { name });
        await expect
          .poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth))
          .toBe(1);
      };
      for (const n of [1, 2, 3]) {
        await expectPhoto(`The poster's photo ${n} of 3 for “${listing.title}”`);
      }
      await expectNoSidewaysScroll(page);
      await page.goto(withOnePhoto.path);
      await expectPhoto(`The poster's photo for “${withOnePhoto.title}”`);

      // On the list under Member Connect, and under All with the other categories.
      await page.goto(MEMBER_CONNECT);
      await expect(cardTitles(page).filter({ hasText: listing.word })).toBeVisible();
      await expect(main).toContainText("Only members see these listings.");
      await expect(cardTitles(page).filter({ hasText: "Tweed-style" })).toHaveCount(0);
      await expectNoSidewaysScroll(page);
      await page
        .getByRole("navigation", { name: "Classifieds categories" })
        .getByRole("link", { name: "All" })
        .click();
      await expect(cardTitles(page).filter({ hasText: "Tweed-style" })).toBeVisible();
      await expect(cardTitles(page).filter({ hasText: listing.word })).toBeVisible();
    });
  });

  test("a member whose membership ends with the page open can't write to the poster", async ({
    page,
  }, testInfo) => {
    await withMembers(testInfo, "connect-ends", async ({ admin, poster, sender }) => {
      const listing = await addConnectListing(admin, poster);
      await clearInbox(page.request, poster.email);
      await signIn(page, sender.email, listing.path);
      const shownAt = Date.now();
      const contact = page.getByRole("region", { name: "Contact the poster" });
      await contact
        .getByRole("textbox", { name: "Your message to Lou T." })
        .fill("Is it still on?");
      await setMembership(admin, sender, ended());
      await waitToSend(page, shownAt);
      await contact.getByRole("button", { name: "Send message" }).click();
      await expect(contact.getByRole("alert")).toContainText("your message wasn't sent");

      const { data, error } = await admin
        .from("listing_messages")
        .select("id")
        .eq("listing_id", listing.id);
      expect(error).toBeNull();
      expect(data).toEqual([]);
      expect(await emailsTo(page.request, poster.email)).toEqual([]);
    });
  });
});
