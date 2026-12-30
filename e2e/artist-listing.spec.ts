import { randomBytes } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { ARTIST_LISTING_MESSAGES } from "../lib/artists/artist-listing-state";
import { FIXTURE_PASSWORD } from "./support/member-files";
import { clientAs, PUBLISHABLE_KEY, secretKey, SUPABASE_URL } from "./support/supabase-auth";

// An Artist member's listing for the public Artist Directory (decision 0041), on My Account and its
// form, against the local Supabase stack: filling it in, opting out and back in, the membership
// ending and renewing, and an administrator hiding it. What the public sees is checked as a visitor
// through Supabase's own APIs, as the directory page reads it.
//
// Each test makes the member it needs, and deletes them, their listing and its photos afterwards.
// The addresses and act names carry the browser project's name, so the desktop and phone runs
// never share a member.

const ADDRESS_PREFIX = "artist-listing.";
const PASSWORD = "artist-listing-e2e-only";
const ADMINISTRATOR = "avery.collins@example.com";
const DAY = 24 * 60 * 60 * 1000;
const FORM = "/account/artist-listing";
const BUCKET = "listing-photos";
/** What a visitor may read of a listing: the directory's fields, and nothing about the member. */
const PUBLIC_COLUMNS = "act_name, photo_path, contact_email, contact_phone, website, social_links";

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

/**
 * The photo's bytes through a short-lived link the server makes, as the directory page does it.
 * Nobody else can see the photo in Storage, or make a link of their own that would outlive the
 * listing.
 */
async function photoThroughTheSite(client: SupabaseClient, path: string): Promise<Buffer> {
  const bucket = visitor().storage.from(BUCKET);
  expect((await bucket.download(path)).error, "a visitor opens the photo").not.toBeNull();
  const signed = await bucket.createSignedUrl(path, 60);
  expect(signed.error, "a visitor makes a link to the photo").not.toBeNull();

  const { data, error } = await client.storage.from(BUCKET).createSignedUrl(path, 60);
  expect(error).toBeNull();
  const response = await fetch(data!.signedUrl);
  expect(response.ok).toBe(true);
  return Buffer.from(await response.arrayBuffer());
}

async function signIn(page: Page, email: string) {
  await page.goto("/sign-in?next=%2Faccount");
  const form = page.getByRole("region", { name: "Sign in with a password" });
  await form.getByLabel("Email address").fill(email);
  await form.getByLabel("Password").fill(PASSWORD);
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

/** Text a camera or phone writes in a photo, which must not reach the public. */
const TAKEN_AT = "Taken at 12 Hidden Hollow Road";

/**
 * `jpeg` as a phone would save it: with a note of where it was taken, and "turn it a quarter turn
 * clockwise to show it" (orientation 6), which is how phones save a photo taken upright.
 */
function asAPhoneSaves(jpeg: Buffer): Buffer {
  const note = Buffer.from(`${TAKEN_AT}\0`, "latin1");
  const tiff = Buffer.alloc(38 + note.length);
  tiff.write("II*\0", 0, "latin1"); // little-endian TIFF
  tiff.writeUInt32LE(8, 4);
  tiff.writeUInt16LE(2, 8); // two entries, in tag order
  tiff.writeUInt16LE(0x010e, 10); // ImageDescription, text at byte 38
  tiff.writeUInt16LE(2, 12);
  tiff.writeUInt32LE(note.length, 14);
  tiff.writeUInt32LE(38, 18);
  tiff.writeUInt16LE(0x0112, 22); // Orientation, 6
  tiff.writeUInt16LE(3, 24);
  tiff.writeUInt32LE(1, 26);
  tiff.writeUInt16LE(6, 30);
  tiff.writeUInt32LE(0, 34); // no more
  note.copy(tiff, 38);
  const payload = Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff]);
  const header = Buffer.from([0xff, 0xe1, 0, 0]);
  header.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([jpeg.subarray(0, 2), header, payload, jpeg.subarray(2)]);
}

/** A 1600 by 800 photo, red on its left half and blue on its right, as a phone saves it. */
async function phonePhoto(page: Page): Promise<Buffer> {
  const base64 = await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 1600;
    canvas.height = 800;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "rgb(200, 0, 0)";
    context.fillRect(0, 0, 800, 800);
    context.fillStyle = "rgb(0, 0, 200)";
    context.fillRect(800, 0, 800, 800);
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg"));
    const bytes = new Uint8Array(await blob!.arrayBuffer());
    return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""));
  });
  return asAPhoneSaves(Buffer.from(base64, "base64"));
}

/** The size of a picture, and its color near the top and near the bottom, as the browser shows it. */
async function look(page: Page, jpeg: Buffer) {
  return page.evaluate(async (base64) => {
    const image = new Image();
    image.src = `data:image/jpeg;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext("2d")!;
    context.drawImage(image, 0, 0);
    const color = (y: number) => {
      const [red, green, blue] = context.getImageData(Math.floor(canvas.width / 2), y, 1, 1).data;
      return red > 150 && blue < 60
        ? "red"
        : blue > 150 && red < 60
          ? "blue"
          : `${red},${green},${blue}`;
    };
    return {
      size: [canvas.width, canvas.height],
      top: color(20),
      bottom: color(canvas.height - 20),
    };
  }, jpeg.toString("base64"));
}

test("an Artist fills in their listing with a photo, and anyone can see it", async ({
  page,
}, testInfo) => {
  await withMember(testInfo, "artist", async (artist, client) => {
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
    const photo = await photoThroughTheSite(client, listing.photo_path);
    expect(photo.includes("Exif")).toBe(false);
    expect(photo.includes(TAKEN_AT)).toBe(false);
    expect(await look(page, photo)).toEqual({ size: [600, 1200], top: "red", bottom: "blue" });

    await main.getByRole("link", { name: "Back to My Account" }).first().click();
    await expect(card.getByText("In the directory", { exact: true })).toBeVisible();
    await expect(card).toContainText("facebook.com/maviscrane");
    await expectNoSidewaysScrolling(page);
  });
});

test("an Artist opts out and back in, and an administrator can hide the listing", async ({
  page,
}, testInfo) => {
  await withMember(testInfo, "artist", async (artist) => {
    const { error } = await (
      await clientAs(artist.email, PASSWORD)
    )
      .from("artist_listings")
      .insert({ act_name: artist.actName, contact_phone: "(479) 555-0123" });
    expect(error).toBeNull();
    expect(await visitorReads(artist.actName)).toMatchObject({ contact_phone: "(479) 555-0123" });

    await signIn(page, artist.email);
    const card = cardOn(page);
    const optOut = card.getByRole("button", { name: "Opt out of the directory" });
    await optOut.click();
    await expect(card.getByRole("status")).toHaveText("You've opted out of the Artist Directory.");
    await expect(card.getByText("Opted out", { exact: true })).toBeVisible();
    expect(await visitorReads(artist.actName)).toBeNull();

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
    expect(await visitorReads(artist.actName)).not.toBeNull();

    const administrator = await clientAs(ADMINISTRATOR, FIXTURE_PASSWORD);
    const { data } = await administrator
      .from("artist_listings")
      .update({ hidden_at: new Date().toISOString() })
      .eq("act_name", artist.actName)
      .select("id");
    expect(data).toHaveLength(1);
    expect(await visitorReads(artist.actName)).toBeNull();
    await page.reload();
    await expect(card.getByText("Hidden", { exact: true })).toBeVisible();
    await expect(card.getByRole("link", { name: "contact the Society" })).toBeVisible();
    await page.goto(FORM);
    await expect(page.getByRole("main")).toContainText(
      "An administrator has hidden your listing, so people can’t see it.",
    );
  });
});

test("the listing leaves the directory when the membership ends, and comes back on renewal", async ({
  page,
}, testInfo) => {
  await withMember(testInfo, "artist", async (artist, client) => {
    const { error } = await (
      await clientAs(artist.email, PASSWORD)
    )
      .from("artist_listings")
      .insert({ act_name: artist.actName, contact_email: "booking@maviscrane.example" });
    expect(error).toBeNull();
    await signIn(page, artist.email);
    const card = cardOn(page);
    await expect(card.getByText("In the directory", { exact: true })).toBeVisible();

    await test.step("the membership ends", async () => {
      await setMembership(client, artist.id, { expires_at: inDays(-1) });
      expect(await visitorReads(artist.actName)).toBeNull();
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
      expect(await visitorReads(artist.actName)).toMatchObject({
        contact_email: "booking@maviscrane.example",
      });
      await page.goto("/account");
      await expect(card.getByText("In the directory", { exact: true })).toBeVisible();
    });

    await test.step("they renew at another level instead", async () => {
      await setMembership(client, artist.id, { level: "individual" });
      expect(await visitorReads(artist.actName)).toBeNull();
      await page.reload();
      await expect(card.getByText("Not shown", { exact: true })).toBeVisible();
    });
  });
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
