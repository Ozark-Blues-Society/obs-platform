import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { FIXTURE_PASSWORD, accessToken, supabaseHeaders } from "./support/member-files";
import { TAKEN_AT, look, phonePhoto } from "./support/photos";
import { SUPABASE_URL } from "./support/supabase-auth";

// Posting a classifieds listing (backlog K-1) against the local Supabase stack, with the synthetic
// fixture members (scripts/fixtures/members.mts). Posting needs an active membership at any level
// (board-decisions §7); a new listing waits for a moderator, unseen by the public.
const ACTIVE_MEMBER = "marcus.lane@example.com"; // Artist, active, phone (479) 555-0119
const LAPSED_MEMBER = "lena.park@example.com"; // Individual, lapsed 14 days ago
const MODERATOR = "dale.ramsey@example.com";
const NEW_LISTING = "/account/listings/new";

// A 1x1 PNG.
const TINY_PHOTO = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

/**
 * A title of this test's own, so tests running at the same time (the two browser projects, and
 * this file's tests in parallel workers) never touch each other's listing.
 */
function listingTitle(testInfo: TestInfo): string {
  return `E2E amp (${testInfo.project.name}, ${testInfo.testId.slice(-8)})`;
}

async function signIn(page: Page, email: string, next: string) {
  await page.goto(`/sign-in?next=${encodeURIComponent(next)}`);
  const form = page.getByRole("region", { name: "Sign in with a password" });
  await form.getByLabel("Email address").fill(email);
  await form.getByLabel("Password").fill(FIXTURE_PASSWORD);
  await form.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(new RegExp(`${next}$`));
}

type ListingRow = {
  id: string;
  status: string;
  category: string;
  price: number | null;
  contact_pref: string;
  photo_paths: string[];
};

test("a visitor is sent to sign in first", async ({ page }) => {
  await page.goto(NEW_LISTING);
  await expect(page).toHaveURL(/\/sign-in\?next=%2Faccount%2Flistings%2Fnew$/);
});

test("a member whose membership has ended is asked to renew, with no form", async ({ page }) => {
  await signIn(page, LAPSED_MEMBER, NEW_LISTING);
  const main = page.getByRole("main");
  await expect(main).toContainText("Your membership ended on");
  await expect(main.getByRole("link", { name: "Renew your membership" })).toHaveAttribute(
    "href",
    "/join",
  );
  await expect(main.getByLabel("Title")).toHaveCount(0);
});

test("the form moves focus to the field to fix", async ({ page }) => {
  await signIn(page, ACTIVE_MEMBER, NEW_LISTING);
  const main = page.getByRole("main");
  await main.getByRole("button", { name: "Submit for review" }).click();
  await expect(main.getByLabel("Category")).toBeFocused();
  await expect(main.getByLabel("Category")).toHaveAccessibleDescription(/Choose a category\./);
});

test.describe("an active member", () => {
  // Remove this run's listing and photos through the Data API and Storage, as the member.
  test.afterEach(async ({ request }, testInfo) => {
    const token = await accessToken(request, ACTIVE_MEMBER);
    const rows = await request.get(`${SUPABASE_URL}/rest/v1/listings`, {
      headers: supabaseHeaders(token),
      params: { select: "id,photo_paths", title: `eq.${listingTitle(testInfo)}` },
    });
    for (const row of (await rows.json()) as ListingRow[]) {
      await request.delete(`${SUPABASE_URL}/rest/v1/listings`, {
        headers: supabaseHeaders(token),
        params: { id: `eq.${row.id}` },
      });
      await request.delete(`${SUPABASE_URL}/storage/v1/object/listing-photos`, {
        headers: supabaseHeaders(token),
        data: { prefixes: row.photo_paths },
      });
    }
  });

  for (const count of [1, 3]) {
    test(`posts a listing with ${count} photo(s), which waits for a moderator, unseen by the public`, async ({
      page,
      request,
    }, testInfo) => {
      const title = listingTitle(testInfo);
      await signIn(page, ACTIVE_MEMBER, NEW_LISTING);
      const main = page.getByRole("main");
      await main.getByLabel("Category").selectOption({ label: "Gear" });
      await main.getByLabel("Title").fill(title);
      await main.getByLabel("Details").fill("Hand-wired, 15 W. Local pickup only.");
      await main.getByLabel("Price (optional)").fill("$650");
      // The choice says the number will be public (decision 0025).
      const byPhone = main.getByLabel("By phone, at (479) 555-0119");
      await expect(byPhone).toHaveAccessibleName(
        /Your number will be shown publicly: anyone who views the listing sees it, members or not\.$/,
      );
      await byPhone.check();

      // A phone's photo, bigger than the site keeps; one that's small enough already; and a PNG.
      const large = await phonePhoto(page, 2400);
      expect(large.includes(TAKEN_AT)).toBe(true);
      const photos = [
        { name: "front.jpg", mimeType: "image/jpeg", buffer: large },
        { name: "back.jpg", mimeType: "image/jpeg", buffer: await phonePhoto(page, 1000) },
        { name: "knobs.png", mimeType: "image/png", buffer: TINY_PHOTO },
      ].slice(0, count);
      for (const [index, photo] of photos.entries()) {
        await main.getByLabel(`Photo ${index + 1}`).setInputFiles(photo);
      }
      await main.getByRole("button", { name: "Submit for review" }).click();

      await expect(main.getByRole("status")).toContainText(
        `Thanks! “${title}” is waiting for a moderator.`,
      );
      // The form is ready for another listing.
      await expect(main.getByLabel("Title")).toHaveValue("");
      await expect(main.getByLabel("Category")).toHaveValue("");
      await expect(main.getByLabel("Photo 1")).toHaveValue("");

      // The member sees it, pending, with the photos in their own folder, in the order chosen.
      const memberToken = await accessToken(request, ACTIVE_MEMBER);
      const read = (token?: string) =>
        request.get(`${SUPABASE_URL}/rest/v1/listings`, {
          headers: supabaseHeaders(token),
          params: {
            select: "id,status,category,price,contact_pref,photo_paths",
            title: `eq.${title}`,
          },
        });
      const [listing] = (await (await read(memberToken)).json()) as ListingRow[];
      expect(listing).toMatchObject({
        status: "pending",
        category: "gear",
        price: 650,
        contact_pref: "phone",
      });
      const sizes = [];
      for (const path of listing.photo_paths) {
        expect(path).toMatch(/^[0-9a-f-]{36}\/[0-9a-f-]{36}\.jpg$/);
        const photoUrl = `${SUPABASE_URL}/storage/v1/object/authenticated/listing-photos/${path}`;
        const photo = await request.get(photoUrl, { headers: supabaseHeaders(memberToken) });
        expect(photo.status()).toBe(200);
        const saved = await photo.body();
        sizes.push((await look(page, saved)).size);
        // What the phone wrote in it, such as where it was taken, stayed on the phone.
        expect(saved.includes("Exif")).toBe(false);
        expect(saved.includes(TAKEN_AT)).toBe(false);

        // The public can't see it until a moderator approves the listing.
        expect((await request.get(photoUrl, { headers: supabaseHeaders() })).ok()).toBe(false);
        const sign = await request.post(
          `${SUPABASE_URL}/storage/v1/object/sign/listing-photos/${path}`,
          { headers: supabaseHeaders(), data: { expiresIn: 60 } },
        );
        expect(sign.ok()).toBe(false);
      }
      expect(sizes).toEqual(
        [
          [800, 1600],
          [500, 1000],
          [1, 1],
        ].slice(0, count),
      );
      expect(await (await read()).json()).toEqual([]);

      // The moderator sees it.
      const moderatorRows = (await (
        await read(await accessToken(request, MODERATOR))
      ).json()) as ListingRow[];
      expect(moderatorRows.map((row) => row.id)).toEqual([listing.id]);
    });
  }

  test("is told when a photo can't be read or doesn't arrive, and nothing is posted or left behind", async ({
    page,
    request,
  }, testInfo) => {
    const title = listingTitle(testInfo);
    await signIn(page, ACTIVE_MEMBER, NEW_LISTING);
    const main = page.getByRole("main");
    await main.getByLabel("Category").selectOption({ label: "Gear" });
    await main.getByLabel("Title").fill(title);
    await main.getByLabel("Details").fill("Hand-wired, 15 W.");
    await main
      .getByLabel("Photo 1")
      .setInputFiles({ name: "front.png", mimeType: "image/png", buffer: TINY_PHOTO });
    // A file the browser can't read as a picture, whatever its name says.
    await main.getByLabel("Photo 2").setInputFiles({
      name: "back.jpg",
      mimeType: "image/jpeg",
      buffer: Buffer.from("not a photo"),
    });
    await main.getByRole("button", { name: "Submit for review" }).click();
    await expect(main.getByLabel("Photo 2")).toBeFocused();
    await expect(main.getByLabel("Photo 2")).toHaveAccessibleDescription(
      "That photo can't be read. Choose a JPEG, PNG or WebP photo.",
    );

    // Of two photos, the second is lost on the way: the first doesn't stay in Storage without it.
    const uploads: string[] = [];
    await page.route(`${SUPABASE_URL}/storage/v1/object/upload/sign/**`, async (route) => {
      uploads.push(new URL(route.request().url()).pathname.split("/listing-photos/")[1]);
      await (uploads.length === 2 ? route.abort() : route.continue());
    });
    await main
      .getByLabel("Photo 2")
      .setInputFiles({ name: "back.png", mimeType: "image/png", buffer: TINY_PHOTO });
    await main.getByRole("button", { name: "Submit for review" }).click();
    await expect(main.getByRole("alert")).toContainText("A photo didn't finish uploading");
    await expect(main.getByLabel("Title")).toHaveValue(title);
    expect(uploads).toHaveLength(2);

    const headers = supabaseHeaders(await accessToken(request, ACTIVE_MEMBER));
    for (const path of uploads) {
      const photo = await request.get(
        `${SUPABASE_URL}/storage/v1/object/authenticated/listing-photos/${path}`,
        { headers },
      );
      expect(photo.ok(), `${path} is still in Storage`).toBe(false);
    }
    const rows = async () => {
      const params = { select: "photo_paths", title: `eq.${title}` };
      const response = await request.get(`${SUPABASE_URL}/rest/v1/listings`, { headers, params });
      return (await response.json()) as Pick<ListingRow, "photo_paths">[];
    };
    expect(await rows()).toEqual([]);

    // Sending it again works, with both.
    await main.getByRole("button", { name: "Submit for review" }).click();
    await expect(main.getByRole("status")).toContainText("is waiting for a moderator.");
    expect((await rows()).map((row) => row.photo_paths)).toEqual([uploads.slice(2)]);
  });
});
