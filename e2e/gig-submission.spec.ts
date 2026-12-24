import { randomBytes } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  expect,
  test,
  type APIRequestContext,
  type Browser,
  type Page,
  type TestInfo,
} from "@playwright/test";
import { GIG_MESSAGES } from "../lib/gigs/gig-state";
import { dateInSocietyTimeZone, societyInstant } from "../lib/society-time";
import { VENUES } from "./fixtures/sanity-events.mts";
import { MAILPIT_URL, emailsTo } from "./support/mailpit";
import { EDITOR } from "./support/member-files";
import { deleteFromStandIn, queryStandIn } from "./support/sanity";
import { secretKey, SUPABASE_URL } from "./support/supabase-auth";

// Member gig submissions (decision 0003, backlog N-1), against the local Supabase stack and the
// e2e stand-in for Sanity, which takes the drafts the website writes with its write token
// (e2e/support/sanity-stand-in.mts) and answers queries about them.
//
// Each test makes the members it needs, with that membership, and deletes them, their drafts and
// the editors' emails about their gigs afterwards. The addresses carry the browser project's name,
// so the desktop and phone runs never share a member.

const ADDRESS_PREFIX = "gigs.";
const PASSWORD = "gig-submission-e2e-only";
const DAY = 24 * 60 * 60 * 1000;
const NEW_GIG = "/account/gigs/new";
/** The made-up write token playwright.config.ts gives the app: it must never reach a browser. */
const WRITE_TOKEN = "e2e-stand-in-write-token";

type Level = "individual" | "band" | "business" | "sponsor";
/** A membership: the level, and the days from now until expires_at. Null: never paid. */
type Membership = { level: Level; expiresInDays: number } | null;
type TestMember = { id: string; email: string };

// A 1x1 PNG.
const PHOTO = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

/** The gig's day: two months ahead, after the fixture events, on the Society's calendar. */
const GIG_DATE = dateInSocietyTimeZone(new Date(Date.now() + 60 * DAY))!;

/** A title of this test's own, so the two browser projects never touch each other's gig. */
const gigTitle = (testInfo: TestInfo) =>
  `E2E gig (${testInfo.project.name}, ${testInfo.testId.slice(-8)})`;

function adminClient(): SupabaseClient {
  return createClient(SUPABASE_URL, secretKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

type GigDraft = {
  _id: string;
  title: string;
  submissionStatus: string;
  submittedBy: { profileId: string; name: string };
  start: string;
  category: string;
  priceText?: string;
  venue: { _ref: string; _weak?: boolean; _strengthenOnPublish?: { type: string } };
  image?: { alt: string; asset: { _ref: string } };
};

/** The member's gigs in the stand-in, drafts included. */
const gigsOf = (request: APIRequestContext, profileId: string) =>
  queryStandIn<GigDraft[]>(
    request,
    `*[_type == "event" && submittedBy.profileId == $profileId]{
      _id, title, submissionStatus, submittedBy, start, category, priceText, venue, image
    }`,
    { profileId },
  );

/** Deletes the member's gigs from the stand-in, with the new venues they brought. */
async function deleteGigsOf(request: APIRequestContext, profileId: string) {
  const gigs = await gigsOf(request, profileId);
  await deleteFromStandIn(request, [
    ...gigs.map((gig) => gig._id),
    ...gigs.filter((gig) => gig.venue?._weak).map((gig) => `drafts.${gig.venue._ref}`),
  ]);
}

/** Deletes the members whose address starts with `prefix`. */
async function deleteMembers(admin: SupabaseClient, prefix: string) {
  const { data, error } = await admin.from("profiles").select("id").like("email", `${prefix}%`);
  expect(error).toBeNull();
  for (const { id } of data ?? []) {
    const { error: deleteError } = await admin.auth.admin.deleteUser(id);
    expect(deleteError).toBeNull();
  }
}

/**
 * Runs `body` with a new member who has this membership, and deletes them and their gigs
 * afterwards, with any an earlier run of the same test left behind.
 */
async function withMember(
  testInfo: TestInfo,
  request: APIRequestContext,
  name: string,
  membership: Membership,
  body: (member: TestMember) => Promise<void>,
) {
  const admin = adminClient();
  const prefix = `${ADDRESS_PREFIX}${testInfo.project.name}.${name}.`;
  await deleteMembers(admin, prefix);
  let member: TestMember | undefined;
  try {
    const email = `${prefix}${randomBytes(4).toString("hex")}@example.com`;
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password: PASSWORD,
      email_confirm: true,
      user_metadata: { first_name: "Sam", last_name: "Rivers" },
    });
    expect(error).toBeNull();
    member = { id: data.user!.id, email };
    if (membership) {
      // The sign-up trigger has made the profile.
      const { error: updateError } = await admin
        .from("profiles")
        .update({
          level: membership.level,
          expires_at: new Date(Date.now() + membership.expiresInDays * DAY).toISOString(),
        })
        .eq("id", member.id);
      expect(updateError).toBeNull();
    }
    await body(member);
  } finally {
    if (member) await deleteGigsOf(request, member.id);
    await deleteMembers(admin, prefix);
    // Every saved gig emails the editors (N-2): take this test's emails out of Mailpit too.
    await request.delete(`${MAILPIT_URL}/api/v1/search`, {
      params: { query: `subject:"${gigTitle(testInfo)}"` },
    });
  }
}

async function signIn(page: Page, email: string, next = "/account") {
  await page.goto(`/sign-in?next=${encodeURIComponent(next)}`);
  const form = page.getByRole("region", { name: "Sign in with a password" });
  await form.getByLabel("Email address").fill(email);
  await form.getByLabel("Password").fill(PASSWORD);
  await form.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(new RegExp(`${next}$`));
}

/** Fills in the form for a gig at a listed venue, with a photo. */
async function fillInGig(page: Page, title: string) {
  const main = page.getByRole("main");
  await main.getByLabel("Title").fill(title);
  await main.getByLabel("Date").fill(GIG_DATE);
  await main.getByLabel("Start time").fill("20:00");
  await main.getByLabel("Venue", { exact: true }).selectOption({ label: VENUES.open.name });
  await main.getByLabel("Price (optional)").fill("$10 at the door");
  await main
    .getByLabel("Description", { exact: true })
    .fill("Hill-country grooves and slide guitar.");
  await main.getByLabel("Photo (optional)").setInputFiles({
    name: "IMG_0042.png",
    mimeType: "image/png",
    buffer: PHOTO,
  });
  await main.getByLabel("Photo description").fill("The band on stage");
}

/** When the gig starts: 8 PM on its day, on the Society's clocks. */
function gigStart(): string {
  const [year, month, day] = GIG_DATE.split("-").map(Number);
  return societyInstant({ year, month, day, hour: 20, minute: 0 }).toISOString();
}

test("a visitor is sent to sign in first", async ({ page }) => {
  await page.goto(NEW_GIG);
  await expect(page).toHaveURL(/\/sign-in\?next=%2Faccount%2Fgigs%2Fnew$/);
});

test("a Band member submits a gig from My Account, which waits unpublished for an editor", async ({
  page,
  request,
}, testInfo) => {
  const title = gigTitle(testInfo);
  await withMember(testInfo, request, "band", { level: "band", expiresInDays: 90 }, async (me) => {
    await signIn(page, me.email);
    const card = page.getByRole("region", { name: "My gigs" });
    await card.getByRole("link", { name: "Submit a gig" }).click();
    await expect(page).toHaveURL(NEW_GIG);
    await expect(page.getByRole("heading", { level: 1, name: "Submit a gig" })).toBeVisible();

    // Nothing is sent until every field checks out: focus goes to the first one to fix.
    const main = page.getByRole("main");
    await main.getByRole("button", { name: "Submit for review" }).click();
    await expect(main.getByLabel("Title")).toBeFocused();
    await expect(main.getByLabel("Title")).toHaveAccessibleDescription(
      new RegExp(GIG_MESSAGES.titleMissing),
    );

    await fillInGig(page, title);
    await main.getByRole("button", { name: "Submit for review" }).click();
    await expect(main.getByRole("status")).toContainText(
      `Thanks! “${title}” is waiting for an editor.`,
    );
    // The form is ready for another gig.
    await expect(main.getByLabel("Title")).toHaveValue("");

    // One draft, for an editor: unpublished, waiting, with who sent it and everything they gave.
    const gigs = await gigsOf(request, me.id);
    expect(gigs).toHaveLength(1);
    const [gig] = gigs;
    expect(gig._id).toMatch(/^drafts\./);
    expect(gig).toMatchObject({
      title,
      submissionStatus: "pending",
      submittedBy: { profileId: me.id, name: "Sam Rivers" },
      start: gigStart(),
      category: "concert",
      priceText: "$10 at the door",
      venue: { _ref: VENUES.open.id },
      image: { alt: "The band on stage" },
    });
    expect(gig.venue._weak).toBeUndefined();
    expect(gig.image?.asset._ref).toMatch(/^image-[0-9a-f]{40}-1x1-png$/);

    // Nobody outside the Studio sees it: there's no published copy, and visitors' queries miss it.
    const publishedId = gig._id.slice("drafts.".length);
    expect(await queryStandIn(request, "*[_id == $id]", { id: publishedId })).toEqual([]);
    expect(
      await queryStandIn(request, "*[_type == 'event' && title == $title]", { title }, "published"),
    ).toEqual([]);
  });
});

test("a gig at a new venue brings the venue as a draft too, which the event points at", async ({
  page,
  request,
}, testInfo) => {
  const title = gigTitle(testInfo);
  await withMember(
    testInfo,
    request,
    "sponsor",
    { level: "sponsor", expiresInDays: 200 },
    async (me) => {
      await signIn(page, me.email, NEW_GIG);
      const main = page.getByRole("main");
      await fillInGig(page, title);
      await main
        .getByLabel("Venue", { exact: true })
        .selectOption({ label: "Somewhere else (enter the venue)" });
      const venue = main.getByRole("group", { name: "The venue" });
      await venue.getByLabel("Venue name").fill(`E2E new venue (${testInfo.project.name})`);
      await venue.getByLabel("Address").fill("12 Main Street\nEureka Springs");
      await venue.getByLabel("Map link (optional)").fill("https://maps.example.com/new-venue");

      // At phone width too, nothing runs off the side of the page.
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBe(0);

      await main.getByRole("button", { name: "Submit for review" }).click();
      await expect(main.getByRole("status")).toContainText(`Thanks! “${title}” is waiting`);

      const [gig] = await gigsOf(request, me.id);
      expect(gig.venue).toMatchObject({
        _weak: true,
        _strengthenOnPublish: { type: "venue" },
      });
      const venueId = gig.venue._ref;
      expect(venueId).not.toMatch(/^drafts\./);
      expect(
        await queryStandIn(
          request,
          '*[_id == $id]{ name, "slug": slug.current, address, mapUrl }',
          {
            id: `drafts.${venueId}`,
          },
        ),
      ).toEqual([
        {
          name: `E2E new venue (${testInfo.project.name})`,
          // Its page's web address (backlog V-3), from the name, for the editor to check.
          slug: `e2e-new-venue-${testInfo.project.name}`,
          address: "12 Main Street\nEureka Springs",
          mapUrl: "https://maps.example.com/new-venue",
        },
      ]);
      // Not published, so no other member gets it on their list of venues.
      expect(await queryStandIn(request, "*[_id == $id]", { id: venueId })).toEqual([]);
    },
  );
});

type Email = { Subject: string; Text: string; HTML: string };

/** The Mailpit search for the emails about the gig called `title`, to `to` or to anyone. */
const aboutGig = (title: string, to?: string) => ({
  query: `${to ? `to:"${to}" ` : ""}subject:"${title}"`,
});

/** Waits for the email to `to` about the gig called `title`, and returns it. */
async function emailAboutGig(request: APIRequestContext, to: string, title: string) {
  let id = "";
  await expect
    .poll(
      async () => {
        const search = await request.get(`${MAILPIT_URL}/api/v1/search`, {
          params: aboutGig(title, to),
        });
        const { messages } = (await search.json()) as { messages: { ID: string }[] };
        id = messages[0]?.ID ?? "";
        return messages.length;
      },
      { message: `an email to ${to} about "${title}"`, timeout: 15_000 },
    )
    .toBe(1);
  return (await (await request.get(`${MAILPIT_URL}/api/v1/message/${id}`)).json()) as Email;
}

test("the editors get an email about the gig, with a link to it in the Studio", async ({
  page,
  request,
  baseURL,
}, testInfo) => {
  const title = gigTitle(testInfo);
  await withMember(
    testInfo,
    request,
    "editors",
    { level: "band", expiresInDays: 90 },
    async (me) => {
      try {
        await signIn(page, me.email, NEW_GIG);
        await fillInGig(page, title);
        await page.getByRole("main").getByRole("button", { name: "Submit for review" }).click();
        await expect(page.getByRole("main").getByRole("status")).toContainText(
          `Thanks! “${title}” is waiting`,
        );
        const [gig] = await gigsOf(request, me.id);
        const eventId = gig._id.slice("drafts.".length);

        // The fixture editor hears about it: the gig, its venue, who sent it, and where to review it.
        const email = await emailAboutGig(request, EDITOR, title);
        expect(email.Subject).toBe(`A gig is waiting for an editor: ${title}`);
        expect(email.Text).toContain(VENUES.open.name);
        expect(email.Text).toMatch(/Sent by +Sam Rivers\r?\n/);
        const review = `${new URL(baseURL!).origin}/studio/structure/memberSubmissions;${eventId}`;
        expect(email.HTML).toContain(`href="${review}"`);
        // The link opens the site's Content Studio.
        expect((await request.get(review)).status()).toBe(200);
        // The member isn't an editor, so they get nothing.
        expect(await emailsTo(request, me.email)).toEqual([]);
      } finally {
        await request.delete(`${MAILPIT_URL}/api/v1/search`, { params: aboutGig(title) });
      }
    },
  );
});

/**
 * Captures the gig form's Server Function request as an active Band member sends it, without
 * letting it through, so the test can send the same request with someone else's session.
 */
async function captureSubmission(page: Page, title: string) {
  let captured: { url: string; headers: Record<string, string>; body: Buffer } | undefined;
  await page.route(`**${NEW_GIG}`, async (route) => {
    const sent = route.request();
    if (sent.method() !== "POST") return route.continue();
    const headers = await sent.allHeaders();
    delete headers.cookie;
    delete headers["content-length"];
    captured = { url: sent.url(), headers, body: sent.postDataBuffer()! };
    await route.abort();
  });
  await fillInGig(page, title);
  await page.getByRole("main").getByRole("button", { name: "Submit for review" }).click();
  await expect.poll(() => captured !== undefined).toBe(true);
  // The request didn't get through, so the form asks the member to try again.
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(GIG_MESSAGES.unavailable);
  return captured!;
}

async function signedInContext(browser: Browser, email: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signIn(page, email);
  return { context, page };
}

test("Individual members and non-members get no form, and the server refuses their gigs", async ({
  page,
  browser,
  request,
}, testInfo) => {
  const title = gigTitle(testInfo);
  await withMember(
    testInfo,
    request,
    "band-capture",
    { level: "band", expiresInDays: 90 },
    (band) =>
      withMember(
        testInfo,
        request,
        "individual",
        { level: "individual", expiresInDays: 90 },
        (individual) =>
          withMember(testInfo, request, "never-paid", null, async (neverPaid) => {
            await signIn(page, band.email, NEW_GIG);
            const submission = await captureSubmission(page, title);

            for (const [who, message] of [
              [individual, GIG_MESSAGES.level],
              [neverPaid, GIG_MESSAGES.join],
            ] as const) {
              const { context, page: theirs } = await signedInContext(browser, who.email);
              try {
                // My Account offers them nothing...
                await expect(
                  theirs.getByRole("heading", { level: 1, name: "My Account" }),
                ).toBeVisible();
                await expect(theirs.getByText("You’re signed in as")).toBeVisible();
                await expect(theirs.getByRole("region", { name: "My gigs" })).toHaveCount(0);
                await expect(theirs.getByRole("link", { name: "Submit a gig" })).toHaveCount(0);

                // ...the form's page says why, with no form...
                await theirs.goto(NEW_GIG);
                const main = theirs.getByRole("main");
                await expect(main).toContainText(
                  "Posting gigs on the events calendar is a benefit of Band, Business and Sponsor memberships.",
                );
                await expect(main.getByLabel("Title")).toHaveCount(0);

                // ...and the server refuses the Band member's request sent with their session.
                const answer = await context.request.fetch(submission.url, {
                  method: "POST",
                  headers: submission.headers,
                  data: submission.body,
                });
                expect(answer.status()).toBe(200);
                expect(await answer.text()).toContain(message);
                expect(await gigsOf(request, who.id)).toEqual([]);
              } finally {
                await context.close();
              }
            }
            // Nothing was written for anyone.
            expect(
              await queryStandIn(request, "*[_type == 'event' && title == $title]._id", { title }),
            ).toEqual([]);
          }),
      ),
  );
});

test("the write token never reaches the browser", async ({ page, request, baseURL }, testInfo) => {
  // What the site itself sends the browser: not the stand-in's live-content stream, which never
  // ends. A prefetch the page drops may never finish either, so each read gets a few seconds.
  const bodies: Promise<string>[] = [];
  page.on("response", (response) => {
    if (!response.url().startsWith(baseURL!)) return;
    if (response.headers()["content-type"]?.startsWith("text/event-stream")) return;
    const giveUp = new Promise<string>((resolve) => setTimeout(() => resolve(""), 5_000));
    bodies.push(Promise.race([response.text().catch(() => ""), giveUp]));
  });
  const sent: string[] = [];
  await withMember(
    testInfo,
    request,
    "business",
    { level: "business", expiresInDays: 30 },
    async (me) => {
      await signIn(page, me.email);
      await page.getByRole("link", { name: "Submit a gig" }).click();
      await fillInGig(page, gigTitle(testInfo));
      const answer = page.waitForResponse(
        (response) => response.url().endsWith(NEW_GIG) && response.request().method() === "POST",
      );
      await page.getByRole("main").getByRole("button", { name: "Submit for review" }).click();
      await expect(page.getByRole("main").getByRole("status")).toContainText("Thanks!");
      expect(await gigsOf(request, me.id)).toHaveLength(1);
      // The Server Function's answer, and both pages in full, as HTML and as the RSC payload a
      // client-side navigation fetches, with the member's session.
      sent.push(await (await answer).text());
      for (const path of ["/account", NEW_GIG]) {
        for (const headers of [{}, { RSC: "1" }] as Record<string, string>[]) {
          const response = await page.request.get(path, { headers });
          expect(response.status()).toBe(200);
          sent.push(await response.text());
        }
      }
    },
  );
  sent.push(...(await Promise.all(bodies)));
  expect(sent.filter(Boolean).length).toBeGreaterThan(10);
  expect(sent.filter((body) => body.includes(WRITE_TOKEN))).toEqual([]);
  // The checks would see it: the form's page holds the venues the server read with the token.
  expect(sent.some((body) => body.includes(VENUES.open.name))).toBe(true);
});
