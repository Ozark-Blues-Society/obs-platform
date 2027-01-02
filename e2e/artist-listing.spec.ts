import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { ARTIST_LISTING_MESSAGES } from "../lib/artists/artist-listing-state";
import { societyMonth } from "../lib/society-time";
import { ARTIST_LISTINGS } from "../scripts/fixtures/artist-listings.mts";
import { startIn } from "./fixtures/clock.mts";
import { FIXTURE_PASSWORD } from "./support/member-files";
import { TAKEN_AT, look, phonePhoto } from "./support/photos";
import { deleteFromStandIn, writeToStandIn } from "./support/sanity";
import { clientAs, PUBLISHABLE_KEY, secretKey, SUPABASE_URL } from "./support/supabase-auth";
import { giveRole } from "./support/supabase-roles";

// An Artist member's listing for the public Artist Directory (decision 0041), on My Account, on its
// form and in the directory, against the local Supabase stack: filling it in, opting out and back in,
// the membership ending and renewing, and an administrator hiding it. What the public sees is checked
// in the directory as a visitor, and through Supabase's own APIs, which anyone can ask too. Its photo
// is also on the Events page, beside the gigs the artist sends in.
//
// Each test makes the member it needs, and deletes them, their listing and its photos afterwards.
// The addresses and act names carry the browser project's name, so the desktop and phone runs
// never share a member.

const ADDRESS_PREFIX = "artist-listing.";
const PASSWORD = "artist-listing-e2e-only";
const ADMINISTRATOR = "avery.collins@example.com";
/** The fixture listings (scripts/fixtures/artist-listings.mts) that nothing keeps out. */
const IN_THE_DIRECTORY = ["Night Owls", "The Ruth Abbott Trio", "Chris Price, solo guitar"];
const DAY = 24 * 60 * 60 * 1000;
const FORM = "/account/artist-listing";
const DIRECTORY = "/artists";
const BUCKET = "listing-photos";
/** What a visitor may read of a listing: the directory's fields, and nothing about the member. */
const PUBLIC_COLUMNS =
  "id, act_name, photo_path, contact_email, contact_phone, website, social_links";

type Artist = { id: string; email: string; actName: string };

function admin(): SupabaseClient {
  return createClient(SUPABASE_URL, secretKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Someone who isn't signed in. */
function visitor(): SupabaseClient {
  return createClient(SUPABASE_URL, PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Deletes the members whose address starts with `prefix`, and the photos in their folders. */
async function deleteMembers(client: SupabaseClient, prefix: string) {
  const { data, error } = await client.from("profiles").select("id").like("email", `${prefix}%`);
  expect(error).toBeNull();
  for (const { id } of data ?? []) {
    const { data: photos } = await client.storage.from(BUCKET).list(id);
    if (photos?.length) {
      const paths = photos.map((photo) => `${id}/${photo.name}`);
      const { error: photoError } = await client.storage.from(BUCKET).remove(paths);
      expect(photoError).toBeNull();
    }
    const { error: deleteError } = await client.auth.admin.deleteUser(id);
    expect(deleteError).toBeNull();
  }
}

/** Runs `body` with a new member at this level, whose membership lasts another year. */
async function withMember(
  testInfo: TestInfo,
  level: "artist" | "individual",
  body: (artist: Artist, client: SupabaseClient) => Promise<void>,
) {
  const client = admin();
  const prefix = `${ADDRESS_PREFIX}${testInfo.project.name}.${testInfo.testId.slice(-8)}.`;
  await deleteMembers(client, prefix);
  try {
    const email = `${prefix}${randomBytes(4).toString("hex")}@example.com`;
    const { data, error } = await client.auth.admin.createUser({
      email,
      password: PASSWORD,
      email_confirm: true,
      user_metadata: { first_name: "Sam", last_name: "Rivers" },
    });
    expect(error).toBeNull();
    const id = data.user!.id;
    await setMembership(client, id, { level, expires_at: inDays(365) });
    const actName = `E2E Band (${testInfo.project.name}, ${testInfo.testId.slice(-8)})`;
    await body({ id, email, actName }, client);
  } finally {
    await deleteMembers(client, prefix);
  }
}

const inDays = (days: number) => new Date(Date.now() + days * DAY).toISOString();

/** What a payment, or the daily job, does to the member's profile. */
async function setMembership(
  client: SupabaseClient,
  id: string,
  membership: { level?: string; expires_at?: string },
) {
  const { error } = await client.from("profiles").update(membership).eq("id", id);
  expect(error).toBeNull();
}

/** The artist's listing as a visitor reads it, or null when they can't. */
async function visitorReads(actName: string) {
  const { data, error } = await visitor()
    .from("artist_listings")
    .select(PUBLIC_COLUMNS)
    .eq("act_name", actName);
  expect(error).toBeNull();
  expect(data!.length).toBeLessThanOrEqual(1);
  return data![0] ?? null;
}

/** Adds the artist's listing as they would, with this photo, and returns it as a visitor reads it. */
async function addListing(
  client: SupabaseClient,
  { id, email, actName }: Artist,
  photo: Buffer,
  contact: { contact_email?: string; contact_phone?: string },
) {
  const photo_path = `${id}/${randomUUID()}.jpg`;
  const { error: uploadError } = await client.storage
    .from(BUCKET)
    .upload(photo_path, photo, { contentType: "image/jpeg" });
  expect(uploadError).toBeNull();
  const artist = await clientAs(email, PASSWORD);
  const { error } = await artist
    .from("artist_listings")
    .insert({ act_name: actName, photo_path, ...contact });
  expect(error).toBeNull();
  return (await visitorReads(actName))!;
}

/**
 * The photo as the site sends it to a visitor. That's the only way to it: nobody but the artist can
 * see it in Storage, or make a link of their own that would outlive the listing.
 */
async function photoFromTheSite(
  baseURL: string,
  { id, photo_path: path }: { id: string; photo_path: string },
  size = "",
): Promise<Buffer> {
  const bucket = visitor().storage.from(BUCKET);
  expect((await bucket.download(path)).error, "a visitor opens the photo").not.toBeNull();
  const signed = await bucket.createSignedUrl(path, 60);
  expect(signed.error, "a visitor makes a link to the photo").not.toBeNull();

  const response = await fetch(`${baseURL}${DIRECTORY}/${id}/photo${size}`);
  expect(response.status).toBe(200);
  return Buffer.from(await response.arrayBuffer());
}

/** The directory, as the site sends it to a visitor. */
async function directoryHtml(baseURL: string): Promise<string> {
  const response = await fetch(`${baseURL}${DIRECTORY}`);
  expect(response.status).toBe(200);
  return response.text();
}

/**
 * What a visitor gets from the site: whether the directory has the act, its photo's status, and that
 * of a copy at another size, which would outlive the listing.
 */
async function onTheSite(baseURL: string, listing: { id: string; act_name: string }) {
  const address = `${DIRECTORY}/${listing.id}/photo`;
  const photo = await fetch(`${baseURL}${address}`);
  const resizer = `${baseURL}/_next/image?w=640&q=75&url=`;
  const resized = await fetch(resizer + encodeURIComponent(address));
  const listed = (await directoryHtml(baseURL)).includes(listing.act_name);
  return { listed, photo: photo.status, resized: resized.status };
}
const SHOWN = { listed: true, photo: 200, resized: 404 };
const GONE = { listed: false, photo: 404, resized: 404 };

async function signIn(page: Page, email: string, password = PASSWORD) {
  await page.goto("/sign-in?next=%2Faccount");
  const form = page.getByRole("region", { name: "Sign in with a password" });
  await form.getByLabel("Email address").fill(email);
  await form.getByLabel("Password").fill(password);
  await form.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/account$/);
}

/** My Account's card for the listing. */
const cardOn = (page: Page) => page.getByRole("region", { name: "Your artist listing" });

async function expectNoSidewaysScrolling(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, "no sideways scrolling").toBeLessThanOrEqual(0);
}

test("an Artist fills in their listing with a photo, and anyone can see it", async ({
  page,
  baseURL,
}, testInfo) => {
  await withMember(testInfo, "artist", async (artist, client) => {
    /** The photos in the artist's folder in Storage. */
    const stored = async () => {
      const { data } = await client.storage.from(BUCKET).list(artist.id);
      return data!.map(({ name }) => name).sort();
    };
    await signIn(page, artist.email);
    const card = cardOn(page);
    await expect(card.getByText("Not filled in", { exact: true })).toBeVisible();
    await expectNoSidewaysScrolling(page);
    await card.getByRole("link", { name: "Fill in your listing" }).click();
    await expect(page).toHaveURL(new RegExp(`${FORM}$`));

    // They're told it's public, and about being under 18, before they add anything.
    const main = page.getByRole("main");
    await expect(main.getByText("Your listing is public.")).toBeVisible();
    await expect(
      main.getByText(/If you’re under 18, you need a parent’s or guardian’s permission/),
    ).toBeVisible();
    await expectNoSidewaysScrolling(page);

    const photoInput = main.getByLabel("Photo (optional)");
    const save = main.getByRole("button", { name: "Save your listing" });
    await main.getByLabel("Act name").fill(artist.actName);
    await main.getByLabel("Website (optional)").fill("www.maviscrane.example");
    await main
      .getByLabel("Social links (optional)")
      .fill("www.facebook.com/maviscrane\ninstagram.com/maviscrane");

    // A file the browser can't read as a picture, whatever its name says.
    await photoInput.setInputFiles({
      name: "band.jpg",
      mimeType: "image/jpeg",
      buffer: Buffer.from("not a photo"),
    });
    await save.click();
    await expect(photoInput).toBeFocused();
    await expect(photoInput).toHaveAccessibleDescription(
      new RegExp(ARTIST_LISTING_MESSAGES.photoUnreadable),
    );
    expect(await visitorReads(artist.actName)).toBeNull();

    const original = await phonePhoto(page);
    expect(original.includes(TAKEN_AT)).toBe(true);
    await photoInput.setInputFiles({ name: "band.jpg", mimeType: "image/jpeg", buffer: original });
    await save.click();
    await expect(main.getByRole("status")).toContainText(
      "Saved. Your listing is in the Artist Directory, where anyone can see it.",
    );
    // The form now shows the photo as it's saved.
    const shown = main.getByRole("img", { name: "Your listing's photo now" });
    await expect(shown).toBeVisible();
    await expect
      .poll(() => shown.evaluate((image: HTMLImageElement) => image.naturalWidth))
      .toBeGreaterThan(0);

    // A visitor reads the listing, and nothing that says which member it is.
    const listing = (await visitorReads(artist.actName))!;
    expect(listing).toEqual({
      id: expect.any(String),
      act_name: artist.actName,
      photo_path: expect.stringMatching(new RegExp(`^${artist.id}/[0-9a-f-]{36}\\.jpg$`)),
      contact_email: null,
      contact_phone: null,
      website: "https://www.maviscrane.example/",
      social_links: "https://www.facebook.com/maviscrane\nhttps://instagram.com/maviscrane",
    });
    const { error } = await visitor()
      .from("artist_listings")
      .select("profile_id")
      .eq("act_name", artist.actName);
    expect(error?.code, "whose listing it is stays private").toBe("42501");

    // The photo is upright and smaller, and says nothing about where it was taken.
    const photo = await photoFromTheSite(baseURL!, listing);
    expect(photo.includes("Exif")).toBe(false);
    expect(photo.includes(TAKEN_AT)).toBe(false);
    expect(await look(page, photo)).toEqual({ size: [600, 1200], top: "red", bottom: "blue" });
    // So does its small copy, for thumbnails, which is kept beside it.
    const small = await photoFromTheSite(baseURL!, listing, "?size=small");
    expect(small.includes("Exif")).toBe(false);
    expect(small.includes(TAKEN_AT)).toBe(false);
    expect(await look(page, small)).toEqual({ size: [160, 320], top: "red", bottom: "blue" });
    const file = listing.photo_path!.split("/")[1];
    expect(await stored()).toEqual([file.replace(".jpg", "-small.jpg"), file]);

    // The directory has the act, its photo and the ways to reach it. It says nothing about which
    // member it is, the photo's address included.
    const html = await directoryHtml(baseURL!);
    expect(html).toContain(`${DIRECTORY}/${listing.id}/photo`);
    expect(html).not.toContain(artist.id);
    await main.getByRole("link", { name: "See the Artist Directory" }).click();
    await expect(page).toHaveURL(new RegExp(`${DIRECTORY}$`));
    const act = page.getByRole("article").filter({ hasText: artist.actName });
    await expect(act.getByRole("link")).toHaveText([
      "maviscrane.example",
      "facebook.com/maviscrane",
      "instagram.com/maviscrane",
    ]);
    const actPhoto = act.getByRole("img", { name: `Photo of ${artist.actName}` });
    await actPhoto.scrollIntoViewIfNeeded();
    await expect
      .poll(() => actPhoto.evaluate((image: HTMLImageElement) => image.naturalWidth))
      .toBe(600);
    await expectNoSidewaysScrolling(page);

    await page.goto("/account");
    await expect(card.getByText("In the directory", { exact: true })).toBeVisible();
    await expect(card).toContainText("facebook.com/maviscrane");
    await expectNoSidewaysScrolling(page);

    // Without the photo, nothing of it stays behind.
    await page.goto(FORM);
    await main.getByLabel("Remove this photo").check();
    await save.click();
    await expect(main.getByRole("status")).toContainText("Saved.");
    expect((await visitorReads(artist.actName))!.photo_path).toBeNull();
    expect(await stored()).toEqual([]);
  });
});

test("an Artist opts out and back in, and an administrator can hide the listing", async ({
  page,
  baseURL,
}, testInfo) => {
  await withMember(testInfo, "artist", async (artist, client) => {
    const listing = await addListing(client, artist, await phonePhoto(page), {
      contact_phone: "(479) 555-0123",
    });
    expect(listing).toMatchObject({ contact_phone: "(479) 555-0123" });
    expect(await onTheSite(baseURL!, listing)).toEqual(SHOWN);

    await signIn(page, artist.email);
    const card = cardOn(page);
    const optOut = card.getByRole("button", { name: "Opt out of the directory" });
    await optOut.click();
    await expect(card.getByRole("status")).toHaveText("You've opted out of the Artist Directory.");
    await expect(card.getByText("Opted out", { exact: true })).toBeVisible();
    expect(await visitorReads(artist.actName)).toBeNull();
    expect(await onTheSite(baseURL!, listing)).toEqual(GONE);

    // The form says so too, in place of saying the listing is public.
    const form = await page.context().newPage();
    await form.goto(FORM);
    await expect(form.getByRole("main")).toContainText(
      "You’ve opted out of the Artist Directory, so your listing isn’t public.",
    );
    await expect(form.getByText("Your listing is public.")).toHaveCount(0);
    await form.close();

    // The button now does the opposite, and still has the focus.
    const optIn = card.getByRole("button", { name: "Opt back in" });
    await expect(optIn).toBeFocused();
    await optIn.press("Enter");
    await expect(card.getByText("In the directory", { exact: true })).toBeVisible();
    expect(await onTheSite(baseURL!, listing)).toEqual(SHOWN);

    const administrator = await clientAs(ADMINISTRATOR, FIXTURE_PASSWORD);
    const { data } = await administrator
      .from("artist_listings")
      .update({ hidden_at: new Date().toISOString() })
      .eq("act_name", artist.actName)
      .select("id");
    expect(data).toHaveLength(1);
    expect(await visitorReads(artist.actName)).toBeNull();
    expect(await onTheSite(baseURL!, listing)).toEqual(GONE);
    await page.reload();
    await expect(card.getByText("Hidden", { exact: true })).toBeVisible();
    await expect(card.getByRole("link", { name: "contact the Society" })).toBeVisible();
    await page.goto(FORM);
    await expect(page.getByRole("main")).toContainText(
      "An administrator has hidden your listing, so people can’t see it.",
    );
  });
});

test("an Artist who opts back in with nothing filled in is told so, and goes on from there", async ({
  page,
}, testInfo) => {
  await withMember(testInfo, "artist", async (artist) => {
    const asArtist = await clientAs(artist.email, PASSWORD);
    const { error } = await asArtist.from("artist_listings").insert({ opted_out: true });
    expect(error).toBeNull();
    await signIn(page, artist.email);
    const card = cardOn(page);
    await expect(card.getByText("Opted out", { exact: true })).toBeVisible();

    await card.getByRole("button", { name: "Opt back in" }).press("Enter");

    // There's nothing to opt out of now, so the button goes. The message and the focus stay.
    await expect(card.getByText("Not filled in", { exact: true })).toBeVisible();
    await expect(card.getByRole("button")).toHaveCount(0);
    await expect(card.getByRole("status")).toHaveText("You've opted back in.");
    await expect(card.getByRole("heading", { name: "Your artist listing" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(card.getByRole("link", { name: "Fill in your listing" })).toBeFocused();
    await expectNoSidewaysScrolling(page);
  });
});

test("the listing leaves the directory when the membership ends, and comes back on renewal", async ({
  page,
  baseURL,
}, testInfo) => {
  await withMember(testInfo, "artist", async (artist, client) => {
    const listing = await addListing(client, artist, await phonePhoto(page), {
      contact_email: "booking@maviscrane.example",
    });
    await signIn(page, artist.email);
    const card = cardOn(page);
    await expect(card.getByText("In the directory", { exact: true })).toBeVisible();

    await test.step("the membership ends", async () => {
      await setMembership(client, artist.id, { expires_at: inDays(-1) });
      expect(await visitorReads(artist.actName)).toBeNull();
      expect(await onTheSite(baseURL!, listing)).toEqual(GONE);
      await page.reload();
      await expect(card.getByText("Membership ended", { exact: true })).toBeVisible();
      await expect(card).toContainText(
        "It comes back by itself when you renew as an Artist member",
      );
      // No way to change it now, except to make sure it doesn't come back.
      await expect(card.getByRole("link", { name: "Edit your listing" })).toHaveCount(0);
      await page.goto(FORM);
      await expect(page.getByRole("main")).toContainText("Your membership ended on");
      await expect(page.getByRole("button", { name: "Save your listing" })).toHaveCount(0);
    });

    await test.step("they renew", async () => {
      await setMembership(client, artist.id, { expires_at: inDays(364) });
      expect(await visitorReads(artist.actName)).toEqual(listing);
      expect(await onTheSite(baseURL!, listing)).toEqual(SHOWN);
      await page.goto("/account");
      await expect(card.getByText("In the directory", { exact: true })).toBeVisible();
    });

    await test.step("they renew at another level instead", async () => {
      await setMembership(client, artist.id, { level: "individual" });
      expect(await visitorReads(artist.actName)).toBeNull();
      expect(await onTheSite(baseURL!, listing)).toEqual(GONE);
      await page.reload();
      await expect(card.getByText("Not shown", { exact: true })).toBeVisible();
    });
  });
});

test("a gig an Artist sent in shows their photo on the Events page, only while the listing is public", async ({
  page,
  request,
}, testInfo) => {
  await withMember(testInfo, "artist", async (artist, client) => {
    const listing = await addListing(client, artist, await phonePhoto(page), {
      contact_phone: "(479) 555-0123",
    });
    // More than two years ahead, so no list or feed another test checks has them, and in a month
    // nobody has opened: the site remembers what a month showed. The odd months are the phone's.
    const odd = testInfo.project.name === "phone" ? 1 : 0;
    const start = startIn(31 * (30 + 2 * randomInt(200) + odd));
    const sent = (title: string, by: { directorOf?: object } = {}) => ({
      _id: `event-${randomUUID()}`,
      _type: "event",
      title: `${title} ${artist.actName}`,
      slug: { _type: "slug", current: randomUUID() },
      start,
      visibility: { audience: "everyone" },
      submittedBy: { profileId: artist.id, name: "Sam Rivers", ...by },
      submissionStatus: "published",
    });
    const gig = sent("Gig by");
    // The venue's event: the band that plays needn't be its director's.
    const venuesEvent = sent("Sent for a venue by", {
      directorOf: { _type: "reference", _ref: "venue-e2e-old-mill" },
    });
    const calendar = `/events?month=${societyMonth(new Date(start))}&view=list`;
    const card = ({ title }: { title: string }) =>
      page.getByRole("article").filter({ hasText: title });
    const photo = card(gig).getByRole("img", { name: `Photo of ${artist.actName}` });

    /** The calendar as the artist sees it, signed in, and as the site sends it to a visitor. */
    const expectPhoto = async (shown: boolean) => {
      await page.goto(calendar);
      await expect(card(venuesEvent)).toBeVisible();
      await expect(card(venuesEvent).getByRole("img")).toHaveCount(0);
      await expect(card(gig)).toBeVisible();
      await expect(card(gig).getByRole("img")).toHaveCount(shown ? 1 : 0);
      const html = await (await request.get(calendar)).text();
      expect(html).toContain(gig.title);
      expect(html.includes(listing.id), "the photo is in the page").toBe(shown);
      // The photo is of an act. Whose account sent the gig is for the editors.
      expect(html).not.toContain(artist.id);
      expect(html).not.toContain("Sam Rivers");
    };

    await writeToStandIn(request, [{ create: gig }, { create: venuesEvent }]);
    try {
      await signIn(page, artist.email);
      await test.step("in the directory", async () => {
        await expectPhoto(true);
        await photo.scrollIntoViewIfNeeded();
        await expect
          .poll(() => photo.evaluate((image: HTMLImageElement) => image.naturalWidth))
          .toBeGreaterThan(0);
        await expectNoSidewaysScrolling(page);
      });

      const asArtist = await clientAs(artist.email, PASSWORD);
      const administrator = await clientAs(ADMINISTRATOR, FIXTURE_PASSWORD);
      const change = async (as: SupabaseClient, values: object) => {
        const table = as.from("artist_listings");
        const { data } = await table.update(values).eq("id", listing.id).select("id");
        expect(data).toHaveLength(1);
      };
      await test.step("opted out, and back in", async () => {
        await change(asArtist, { opted_out: true });
        await expectPhoto(false);
        await change(asArtist, { opted_out: false });
        await expectPhoto(true);
      });
      await test.step("hidden by an administrator, and shown again", async () => {
        await change(administrator, { hidden_at: new Date().toISOString() });
        await expectPhoto(false);
        await change(administrator, { hidden_at: null });
        await expectPhoto(true);
      });
      await test.step("the membership has ended", async () => {
        await setMembership(client, artist.id, { expires_at: inDays(-1) });
        await expectPhoto(false);
      });
    } finally {
      await deleteFromStandIn(request, [gig._id, venuesEvent._id]);
    }
  });
});

test("an administrator hides a listing on the admin screen, and shows it again", async ({
  page,
  baseURL,
}, testInfo) => {
  await withMember(testInfo, "artist", async (artist, client) => {
    const listing = await addListing(client, artist, await phonePhoto(page), {
      contact_email: `${"b".repeat(60)}@${"c".repeat(60)}.example`,
    });
    await signIn(page, ADMINISTRATOR, FIXTURE_PASSWORD);
    await page.goto("/admin");
    const menu = page.getByRole("navigation", { name: "Admin" });
    await menu.getByRole("link", { name: "Artist Directory" }).click();
    await expect(page).toHaveURL(/\/admin\/artists$/);

    const main = page.getByRole("main");
    const item = main.getByRole("listitem").filter({
      has: page.getByRole("heading", { name: artist.actName }),
    });
    await expect(item.getByText("In the directory", { exact: true })).toBeVisible();
    await expect(item.getByRole("link", { name: "Sam Rivers" })).toHaveAttribute(
      "href",
      `/admin/members/${artist.id}`,
    );
    await expectNoSidewaysScrolling(page);

    await item.getByRole("button", { name: `Hide ${artist.actName}` }).press("Enter");
    const outcome = main.getByRole("status");
    await expect(outcome).toHaveText(
      `“${artist.actName}” is hidden. People don't see it in the Artist Directory any more.`,
    );
    await expect(item.getByText("Hidden", { exact: true })).toBeVisible();
    expect(await visitorReads(artist.actName)).toBeNull();
    expect(await onTheSite(baseURL!, listing)).toEqual(GONE);

    // The administrator still sees what's in it.
    await page.reload();
    const photo = item.getByRole("img", { name: `Photo of ${artist.actName}` });
    await photo.scrollIntoViewIfNeeded();
    await expect
      .poll(() => photo.evaluate((image: HTMLImageElement) => image.naturalWidth))
      .toBeGreaterThan(0);

    await item.getByRole("button", { name: `Show again: ${artist.actName}` }).press("Enter");
    await expect(outcome).toHaveText(`“${artist.actName}” isn't hidden any more.`);
    // The button now does the opposite, and still has the focus.
    await expect(item.getByRole("button", { name: `Hide ${artist.actName}` })).toBeFocused();
    expect(await onTheSite(baseURL!, listing)).toEqual(SHOWN);
  });
});

test("only administrators can hide a listing", async ({ page }) => {
  await signIn(page, "dale.ramsey@example.com", FIXTURE_PASSWORD); // a moderator
  await page.goto("/admin/artists");
  const main = page.getByRole("main");
  await expect(main.getByText("Only administrators can hide artist listings.")).toBeVisible();
  await expect(main.getByRole("listitem")).toHaveCount(0);
  await expect(main.getByRole("button")).toHaveCount(0);
});

test("a member who isn't an Artist sees no listing, and no form", async ({ page }, testInfo) => {
  await withMember(testInfo, "individual", async (member) => {
    await signIn(page, member.email);
    // The account's last part is in: a card would be too.
    await expect(page.getByRole("region", { name: "My listings" })).toBeVisible();
    await expect(cardOn(page)).toHaveCount(0);
    await page.goto(FORM);
    await expect(page.getByRole("main")).toContainText(
      "The Artist Directory is for Artist members",
    );
    await expect(page.getByRole("button", { name: "Save your listing" })).toHaveCount(0);
  });
});

test("an administrator who is an Artist gets their own listing, not one of everybody's", async ({
  page,
  request,
}, testInfo) => {
  await withMember(testInfo, "artist", async (artist) => {
    const administrator = { admin: ADMINISTRATOR, password: FIXTURE_PASSWORD };
    await giveRole(request, administrator, artist.email, "admin");
    await signIn(page, artist.email);
    await expect(cardOn(page).getByText("Not filled in", { exact: true })).toBeVisible();
    await page.goto(FORM);
    await expect(page.getByRole("button", { name: "Save your listing" })).toBeVisible();
    await expect(page.getByLabel("Act name")).toHaveValue("");
  });
});

test("the directory shows everyone the same listings, their own and the hidden ones left out", async ({
  page,
}) => {
  const acts = ARTIST_LISTINGS.map(({ actName }) => actName);
  const listed = async () => {
    await page.goto(DIRECTORY);
    await expect(page.getByRole("article").first()).toBeVisible();
    const headings = await page.getByRole("article").getByRole("heading").allTextContents();
    return acts.filter((act) => headings.includes(act));
  };
  expect(await listed()).toEqual(IN_THE_DIRECTORY);

  // Two people the database shows more: an artist who has opted out, and an administrator.
  for (const email of ["ray.booker@example.com", ADMINISTRATOR]) {
    await page.context().clearCookies();
    await signIn(page, email, FIXTURE_PASSWORD);
    expect(await listed(), email).toEqual(IN_THE_DIRECTORY);
  }
});

test("a photo that's gone from Storage leaves a plain surface in its place", async ({
  page,
}, testInfo) => {
  await withMember(testInfo, "artist", async (artist, client) => {
    const contact = { contact_phone: "(479) 555-0123" };
    const listing = await addListing(client, artist, await phonePhoto(page), contact);
    const { error } = await client.storage.from(BUCKET).remove([listing.photo_path]);
    expect(error).toBeNull();

    await page.goto(DIRECTORY);
    const act = page.getByRole("article").filter({ hasText: artist.actName });
    await act.scrollIntoViewIfNeeded();
    await expect(act.locator("span[aria-hidden=true]")).toBeVisible();
    await expect(act.locator("img")).toHaveCount(0);
    await expect(act.getByRole("link", { name: "(479) 555-0123" })).toBeVisible();
  });
});
