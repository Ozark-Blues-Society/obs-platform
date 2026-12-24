import { randomBytes, randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  expect,
  test,
  type APIRequestContext,
  type Locator,
  type Page,
  type TestInfo,
} from "@playwright/test";
import { GIG_MESSAGES, GIGS_PER_DAY, PENDING_GIGS_MAX } from "../lib/gigs/gig-state";
import { dateInSocietyTimeZone, societyInstant } from "../lib/society-time";
import { VENUES } from "./fixtures/sanity-events.mts";
import { MAILPIT_URL } from "./support/mailpit";
import { deleteFromStandIn, queryStandIn, writeToStandIn } from "./support/sanity";
import { secretKey, SUPABASE_URL } from "./support/supabase-auth";

// My gigs on My Account, and the limits on sending gigs (decision 0003, backlog N-3), against the
// local Supabase stack and the e2e stand-in for Sanity. Gigs a member sent earlier are written to
// the stand-in directly: drafts as the website saves them, declined as the Studio's Decline leaves
// them (backlog N-2). Never a published copy: every spec in a run shares the stand-in, and a
// published event would show on their calendars. lib/gigs/my-gigs-state.test.ts and
// sanity/content/gig-submissions.test.ts cover published gigs.
//
// Each test makes the member it needs, and deletes them (with them goes the database's record of
// the gigs they sent), their gigs and the editors' emails about them afterwards. The addresses
// carry the browser project's name, so the desktop and phone runs never share a member.

const ADDRESS_PREFIX = "my-gigs.";
const PASSWORD = "my-gigs-e2e-only";
const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const NEW_GIG = "/account/gigs/new";

type TestMember = { id: string; email: string };

function adminClient(): SupabaseClient {
  return createClient(SUPABASE_URL, secretKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** The day `days` from now, on the Society's calendar. */
const dayFromNow = (days: number) => dateInSocietyTimeZone(new Date(Date.now() + days * DAY))!;

/** What every title of this test ends with, so the two browser projects never share one. */
const titleTag = (testInfo: TestInfo) => `(${testInfo.project.name}, ${testInfo.testId.slice(-8)})`;

/** A title of this test's own, so the two browser projects never touch each other's gigs. */
const titleFor = (testInfo: TestInfo, what: string) => `E2E ${what} ${titleTag(testInfo)}`;

/** The member's gigs in the stand-in, drafts included. */
const gigsOf = (request: APIRequestContext, profileId: string) =>
  queryStandIn<{ _id: string; title: string }[]>(
    request,
    `*[_type == "event" && submittedBy.profileId == $profileId] | order(title asc){ _id, title }`,
    { profileId },
  );

/**
 * A gig as the website saves it (lib/gigs/gig-documents.ts): a draft, waiting for an editor unless
 * an editor declined it. At 8 PM, `days` from now.
 */
function gigDraft(
  profileId: string,
  title: string,
  days: number,
  submissionStatus: "pending" | "declined" = "pending",
) {
  const date = dayFromNow(days);
  const [year, month, day] = date.split("-").map(Number);
  return {
    _id: `drafts.${randomUUID()}`,
    _type: "event",
    submittedBy: { profileId, name: "Sam Rivers" },
    submissionStatus,
    title,
    slug: { _type: "slug", current: `e2e-gig-${randomBytes(4).toString("hex")}-${date}` },
    start: societyInstant({ year, month, day, hour: 20, minute: 0 }).toISOString(),
    recurrence: { frequency: "none" },
    venue: { _type: "reference", _ref: VENUES.open.id },
    category: "concert",
    visibility: { _type: "visibility", audience: "everyone" },
  };
}

const seed = (request: APIRequestContext, drafts: readonly { _id: string }[]) =>
  writeToStandIn(
    request,
    drafts.map((doc) => ({ createOrReplace: doc })),
  );

/** How many gigs the database's record says the member sent in the last day. */
async function paceOf(admin: SupabaseClient, profileId: string): Promise<number> {
  const { count, error } = await admin
    .from("gig_submissions")
    .select("id", { count: "exact", head: true })
    .eq("profile_id", profileId);
  expect(error).toBeNull();
  return count ?? 0;
}

/** Makes the record say the member sent `count` gigs in the last day, an hour apart, the last an hour ago. */
async function setPace(admin: SupabaseClient, profileId: string, count: number) {
  const { error } = await admin.from("gig_submissions").delete().eq("profile_id", profileId);
  expect(error).toBeNull();
  const rows = Array.from({ length: count }, (_, index) => ({
    profile_id: profileId,
    submitted_at: new Date(Date.now() - (index + 1) * HOUR).toISOString(),
  }));
  const { error: insertError } = await admin.from("gig_submissions").insert(rows);
  expect(insertError).toBeNull();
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
 * Runs `body` with a new Band member whose membership ends `expiresInDays` from now (in the past
 * when negative), and deletes them and their gigs afterwards, with any an earlier run of the same
 * test left behind.
 */
async function withMember(
  testInfo: TestInfo,
  request: APIRequestContext,
  name: string,
  expiresInDays: number,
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
    // The sign-up trigger has made the profile.
    const { error: updateError } = await admin
      .from("profiles")
      .update({
        level: "band",
        expires_at: new Date(Date.now() + expiresInDays * DAY).toISOString(),
      })
      .eq("id", member.id);
    expect(updateError).toBeNull();
    await body(member);
  } finally {
    if (member) {
      const gigs = await gigsOf(request, member.id);
      await deleteFromStandIn(
        request,
        gigs.map((gig) => gig._id),
      );
    }
    await deleteMembers(admin, prefix);
    // Every gig the website saves emails the editors (N-2): take this test's emails out of
    // Mailpit too.
    await request.delete(`${MAILPIT_URL}/api/v1/search`, {
      params: { query: `subject:"${titleTag(testInfo)}"` },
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

/** Fills in the form for a gig at a listed venue, a month ahead. */
async function fillInGig(page: Page, title: string) {
  const main = page.getByRole("main");
  await main.getByLabel("Title").fill(title);
  await main.getByLabel("Date").fill(dayFromNow(30));
  await main.getByLabel("Start time").fill("20:00");
  await main.getByLabel("Venue", { exact: true }).selectOption({ label: VENUES.open.name });
  await main
    .getByLabel("Description", { exact: true })
    .fill("Hill-country grooves and slide guitar.");
}

const send = (page: Page) =>
  page.getByRole("main").getByRole("button", { name: "Submit for review" }).click();

/** My Account's My gigs, and the entry there for the gig with this title. */
const myGigs = (page: Page) => page.getByRole("region", { name: "My gigs" });
const entry = (card: Locator, title: string) =>
  card.getByRole("listitem").filter({ hasText: title });

async function expectNoSidewaysScrolling(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, "no sideways scrolling").toBeLessThanOrEqual(0);
}

test("My Account lists the member's gigs and where each stands, and none of them is on the site", async ({
  page,
  request,
}, testInfo) => {
  await withMember(testInfo, request, "list", 90, async (me) => {
    const waiting = gigDraft(me.id, titleFor(testInfo, "waiting"), 20);
    const declined = gigDraft(me.id, titleFor(testInfo, "declined"), 10, "declined");
    const over = gigDraft(me.id, titleFor(testInfo, "over"), -3, "declined");
    const theirs = gigDraft(randomUUID(), titleFor(testInfo, "theirs"), 15);
    await seed(request, [waiting, declined, over, theirs]);
    try {
      await signIn(page, me.email);
      const card = myGigs(page);
      // Soonest first; the gig that's over has dropped off, and another member's isn't there.
      await expect(card.getByRole("heading", { level: 3 })).toHaveText([
        declined.title,
        waiting.title,
      ]);
      await expect(entry(card, declined.title)).toContainText("Declined");
      await expect(entry(card, waiting.title)).toContainText("Waiting for an editor");
      // Only a published gig links to its page.
      await expect(card.getByRole("link")).toHaveText(["Submit a gig"]);
      await expect(card.getByRole("link", { name: "Submit a gig" })).toHaveAttribute(
        "href",
        NEW_GIG,
      );
      await expect(card).toContainText(
        `Up to ${PENDING_GIGS_MAX} of your gigs can wait for an editor at one time.`,
      );
      await expectNoSidewaysScrolling(page);

      // The drafts stay unpublished: the gig waiting has no page, not even for the member.
      await page.goto(`/events/${waiting.slug.current}`);
      await expect(page.getByText("This page could not be found.")).toBeVisible();
      const calendar = await request.get(`/events/${waiting.slug.current}/calendar.ics`);
      expect(calendar.status()).toBe(404);
    } finally {
      await deleteFromStandIn(request, [theirs._id]);
    }
  });
});

test(`${PENDING_GIGS_MAX} gigs waiting is the most: the server refuses another, and My Account and the form say why`, async ({
  page,
  request,
}, testInfo) => {
  await withMember(testInfo, request, "five", 90, async (me) => {
    const admin = adminClient();
    await seed(
      request,
      [1, 2, 3, 4].map((n) => gigDraft(me.id, titleFor(testInfo, `waiting ${n}`), 10 + n)),
    );
    await signIn(page, me.email, NEW_GIG);
    const main = page.getByRole("main");
    await fillInGig(page, titleFor(testInfo, "one too many"));
    // Meanwhile a fifth arrives, sent from another tab, say.
    const fifth = gigDraft(me.id, titleFor(testInfo, "waiting 5"), 15);
    await seed(request, [fifth]);
    await send(page);
    await expect(main.getByRole("alert")).toHaveText(GIG_MESSAGES.pendingFull);
    // Nothing was saved, and nothing counts against the member's pace.
    expect(await gigsOf(request, me.id)).toHaveLength(PENDING_GIGS_MAX);
    expect(await paceOf(admin, me.id)).toBe(0);

    // The form's page now says why, with no form.
    await page.goto(NEW_GIG);
    await expect(main).toContainText(GIG_MESSAGES.pendingFull);
    await expect(main.getByLabel("Title")).toHaveCount(0);
    await main.getByRole("link", { name: "See your gigs on My Account" }).click();
    await expect(page).toHaveURL(/\/account$/);

    const card = myGigs(page);
    await expect(card.getByRole("listitem")).toHaveCount(PENDING_GIGS_MAX);
    await expect(card).toContainText(GIG_MESSAGES.pendingFull);
    await expect(card.getByRole("link", { name: "Submit a gig" })).toHaveCount(0);

    // An editor declines one: there's room for another.
    await writeToStandIn(request, [
      { createOrReplace: { ...fifth, submissionStatus: "declined" } },
    ]);
    await page.reload();
    await expect(entry(card, fifth.title)).toContainText("Declined");
    await expect(card.getByRole("link", { name: "Submit a gig" })).toBeVisible();
    await expect(card).not.toContainText(GIG_MESSAGES.pendingFull);
  });
});

test("a member's gigs go out at a pace: not straight after one another, and so many a day", async ({
  page,
  request,
}, testInfo) => {
  await withMember(testInfo, request, "pace", 90, async (me) => {
    const admin = adminClient();
    await signIn(page, me.email, NEW_GIG);
    const main = page.getByRole("main");
    const first = titleFor(testInfo, "first");
    await fillInGig(page, first);
    await send(page);
    await expect(main.getByRole("status")).toContainText(
      `Thanks! “${first}” is waiting for an editor.`,
    );
    expect(await paceOf(admin, me.id)).toBe(1);

    // Another straight away is too soon.
    const second = titleFor(testInfo, "second");
    await fillInGig(page, second);
    await send(page);
    await expect(main.getByRole("alert")).toHaveText(GIG_MESSAGES.tooSoon);
    expect((await gigsOf(request, me.id)).map((gig) => gig.title)).toEqual([first]);
    expect(await paceOf(admin, me.id)).toBe(1);

    // A day's worth already, an hour apart: past the day's limit, however far apart they were.
    await setPace(admin, me.id, GIGS_PER_DAY);
    await send(page);
    await expect(main.getByRole("alert")).toHaveText(GIG_MESSAGES.dayFull);
    // The form keeps the gig, to send another day.
    await expect(main.getByLabel("Title")).toHaveValue(second);
    expect(await gigsOf(request, me.id)).toHaveLength(1);

    // One under the limit, it goes.
    await setPace(admin, me.id, GIGS_PER_DAY - 1);
    await send(page);
    await expect(main.getByRole("status")).toContainText(
      `Thanks! “${second}” is waiting for an editor.`,
    );
    expect(await gigsOf(request, me.id)).toHaveLength(2);
    expect(await paceOf(admin, me.id)).toBe(GIGS_PER_DAY);
  });
});

test("a member whose membership has ended still sees the gigs they sent, without the form", async ({
  page,
  request,
}, testInfo) => {
  await withMember(testInfo, request, "lapsed", -5, async (me) => {
    const waiting = gigDraft(me.id, titleFor(testInfo, "waiting"), 12);
    await seed(request, [waiting]);
    await signIn(page, me.email);
    const card = myGigs(page);
    await expect(entry(card, waiting.title)).toContainText("Waiting for an editor");
    await expect(card).toContainText(
      "Posting gigs is a benefit of Band, Business and Sponsor memberships while they’re current.",
    );
    await expect(card.getByRole("link", { name: "Submit a gig" })).toHaveCount(0);
    await expect(card).not.toContainText("Playing a show?");
  });
});
