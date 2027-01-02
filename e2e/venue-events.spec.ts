import { randomBytes, randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test, type APIRequestContext, type Page, type TestInfo } from "@playwright/test";
import {
  GIGS_PER_DAY,
  PENDING_GIGS_MAX,
  PENDING_VENUE_EVENTS_MAX,
  VENUE_EVENT_MESSAGES,
  VENUE_EVENTS_PER_DAY,
} from "../lib/gigs/gig-state";
import { dateInSocietyTimeZone, societyInstant } from "../lib/society-time";
import { JUKE_JOINT } from "./fixtures/sanity-content.mts";
import { VENUES } from "./fixtures/sanity-events.mts";
import { MAILPIT_URL } from "./support/mailpit";
import { EDITOR } from "./support/member-files";
import { deleteFromStandIn, queryStandIn, writeToStandIn } from "./support/sanity";
import { secretKey, SUPABASE_URL } from "./support/supabase-auth";
import { linkVenue, unlinkVenues } from "./support/supabase-roles";

// A venue's director adds events at their venue from My Account (backlog V-4, decision 0030),
// against the local Supabase stack and the e2e stand-in for Sanity. The form and the drafts are the
// members' gigs' (e2e/gig-submission.spec.ts): this covers what's the director's own.
//
// Each test makes the member it needs, links them to the venue as an administrator does, and
// deletes them (with them go the link and the record of what they sent), their events and the
// editors' emails about them afterwards. The addresses carry the browser project's name, so the
// desktop and phone runs never share a member. Never a published event: every spec in a run shares
// the stand-in, and it would show on their calendars.

const ADDRESS_PREFIX = "venue-events.";
const PASSWORD = "venue-events-e2e-only";
const ADMINISTRATOR = { admin: "avery.collins@example.com", password: "obs-local-dev" };
const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const VENUE = VENUES.open;
const FORM = `/account/venues/${VENUE.id}/events/new`;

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
const titleFor = (testInfo: TestInfo, what: string) => `E2E ${what} ${titleTag(testInfo)}`;

type EventDraft = {
  _id: string;
  title: string;
  submissionStatus: string;
  submittedBy: { profileId: string; name: string; directorOf?: object };
  venue: { _ref: string };
  visibility: { audience: string };
};

/** What the member sent, as the stand-in has it, drafts included. */
const sentBy = (request: APIRequestContext, profileId: string) =>
  queryStandIn<EventDraft[]>(
    request,
    `*[_type == "event" && submittedBy.profileId == $profileId] | order(title asc)`,
    { profileId },
  );

/** An event waiting for an editor, as the website saves it: the director's, or a gig of their own. */
function waitingDraft(profileId: string, title: string, directorOf: string | null) {
  const date = dayFromNow(20);
  const [year, month, day] = date.split("-").map(Number);
  return {
    _id: `drafts.${randomUUID()}`,
    _type: "event",
    submittedBy: {
      profileId,
      name: "Sam Rivers",
      ...(directorOf && { directorOf: { _type: "reference", _ref: directorOf, _weak: true } }),
    },
    submissionStatus: "pending",
    title,
    slug: { _type: "slug", current: `e2e-event-${randomBytes(4).toString("hex")}-${date}` },
    start: societyInstant({ year, month, day, hour: 20, minute: 0 }).toISOString(),
    recurrence: { frequency: "none" },
    venue: { _type: "reference", _ref: VENUE.id },
    category: "concert",
    visibility: { _type: "visibility", audience: "everyone" },
  };
}

/**
 * Makes the database's record say the member sent these in the last day, an hour or more ago:
 * `own` gigs of their own, and `atVenue` events as the venue's director.
 */
async function setPace(profileId: string, { own = 0, atVenue = 0 } = {}) {
  const admin = adminClient();
  const { error } = await admin.from("gig_submissions").delete().eq("profile_id", profileId);
  expect(error).toBeNull();
  const row = (venue_id: string | null) => (_: unknown, index: number) => ({
    profile_id: profileId,
    submitted_at: new Date(Date.now() - HOUR - index * 60 * 1000).toISOString(),
    venue_id,
  });
  const rows = [
    ...Array.from({ length: own }, row(null)),
    ...Array.from({ length: atVenue }, row(VENUE.id)),
  ];
  if (rows.length === 0) return;
  const { error: insertError } = await admin.from("gig_submissions").insert(rows);
  expect(insertError).toBeNull();
}

/** Sets the member's level and when their membership ends: in the past when negative. */
async function setMembership(profileId: string, level: string, expiresInDays: number) {
  const { error } = await adminClient()
    .from("profiles")
    .update({ level, expires_at: new Date(Date.now() + expiresInDays * DAY).toISOString() })
    .eq("id", profileId);
  expect(error).toBeNull();
}

/** Deletes the members whose address starts with `prefix`. */
async function deleteMembers(prefix: string) {
  const admin = adminClient();
  const { data, error } = await admin.from("profiles").select("id").like("email", `${prefix}%`);
  expect(error).toBeNull();
  for (const { id } of data ?? []) {
    const { error: deleteError } = await admin.auth.admin.deleteUser(id);
    expect(deleteError).toBeNull();
  }
}

/**
 * Runs `body` with a new active Individual member who directs VENUE (every level may: decision
 * 0041), and cleans up afterwards, with any an earlier run of the same test left behind.
 */
async function withDirector(
  testInfo: TestInfo,
  request: APIRequestContext,
  name: string,
  body: (member: TestMember) => Promise<void>,
) {
  const prefix = `${ADDRESS_PREFIX}${testInfo.project.name}.${name}.`;
  await deleteMembers(prefix);
  let member: TestMember | undefined;
  try {
    const email = `${prefix}${randomBytes(4).toString("hex")}@example.com`;
    const { data, error } = await adminClient().auth.admin.createUser({
      email,
      password: PASSWORD,
      email_confirm: true,
      user_metadata: { first_name: "Sam", last_name: "Rivers" },
    });
    expect(error).toBeNull();
    member = { id: data.user!.id, email };
    await setMembership(member.id, "individual", 90);
    await linkVenue(request, ADMINISTRATOR, email, VENUE.id);
    await body(member);
  } finally {
    if (member) {
      const sent = await sentBy(request, member.id);
      await deleteFromStandIn(
        request,
        sent.map((event) => event._id),
      );
    }
    await deleteMembers(prefix);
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

/** Fills in the form: everything but the venue, which is there already. */
async function fillInEvent(page: Page, title: string) {
  const main = page.getByRole("main");
  await main.getByLabel("Title").fill(title);
  await main.getByLabel("Date").fill(dayFromNow(30));
  await main.getByLabel("Start time").fill("20:00");
  await main.getByLabel("Description", { exact: true }).fill("Hill-country grooves.");
}

const send = (page: Page) =>
  page.getByRole("main").getByRole("button", { name: "Submit for review" }).click();

/** Sends an event with this title, and waits for the form to say it's waiting for an editor. */
async function sendEvent(page: Page, title: string) {
  await fillInEvent(page, title);
  await send(page);
  await expect(page.getByRole("main").getByRole("status")).toContainText(
    `Thanks! “${title}” is waiting for an editor.`,
  );
}

/** The Your venue card on My Account. */
const venueCard = (page: Page) => page.getByRole("region", { name: VENUE.name });

/** My Account, loaded with everything it streams in: My gigs comes after the venue's card. */
async function openAccount(page: Page) {
  await page.goto("/account");
  await expect(page.getByRole("region", { name: "My listings" })).toBeVisible();
  await expect(page.getByText("Loading your gigs…")).toHaveCount(0);
}

async function expectNoSidewaysScrolling(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, "no sideways scrolling").toBeLessThanOrEqual(0);
}

test("a visitor is sent to sign in, and back to the venue's form", async ({ page }) => {
  await page.goto(FORM);
  await expect(page).toHaveURL(`/sign-in?next=${encodeURIComponent(FORM)}`);
});

test("a director adds an event at their venue from My Account, and sees where it stands", async ({
  page,
  request,
}, testInfo) => {
  await withDirector(testInfo, request, "adds", async (me) => {
    await signIn(page, me.email);
    const card = venueCard(page);
    await expect(card).toContainText("Your venue");
    await expect(card.getByRole("link", { name: VENUE.name, exact: true })).toHaveAttribute(
      "href",
      `/venues/${VENUE.slug}`,
    );
    await expectNoSidewaysScrolling(page);
    await card.getByRole("link", { name: `Add an event at ${VENUE.name}` }).click();
    await expect(page).toHaveURL(FORM);
    await expect(page.getByRole("heading", { level: 1, name: "Add an event" })).toBeVisible();

    // The venue is there, and there's no other to choose or enter. By its role: Next.js keeps My
    // Account, which names the venue too, hidden in the page.
    const main = page.getByRole("main");
    await expect(main.getByRole("paragraph").filter({ hasText: VENUE.name })).toBeVisible();
    await expect(main.getByRole("combobox")).toHaveCount(0);
    await expect(main.getByText("Somewhere else (enter the venue)")).toHaveCount(0);
    await expectNoSidewaysScrolling(page);

    const title = titleFor(testInfo, "blues night");
    await sendEvent(page, title);

    // One draft, for an editor, marked as sent by the venue's director. Nothing is published.
    const sent = await sentBy(request, me.id);
    expect(sent).toHaveLength(1);
    expect(sent[0]._id).toMatch(/^drafts\./);
    expect(sent[0]).toMatchObject({
      title,
      submissionStatus: "pending",
      submittedBy: {
        profileId: me.id,
        name: "Sam Rivers",
        directorOf: { _type: "reference", _ref: VENUE.id, _weak: true },
      },
      venue: { _ref: VENUE.id },
      visibility: { audience: "everyone" },
    });
    expect(
      await queryStandIn(request, "*[_type == 'event' && title == $title]", { title }, "published"),
    ).toEqual([]);
    const { data } = await adminClient()
      .from("gig_submissions")
      .select("venue_id")
      .eq("profile_id", me.id);
    expect(data).toEqual([{ venue_id: VENUE.id }]);

    // My gigs lists it, and what an editor decides.
    await openAccount(page);
    const entry = page
      .getByRole("region", { name: "My gigs" })
      .getByRole("listitem")
      .filter({ hasText: title });
    await expect(entry).toContainText("Waiting for an editor");
    await writeToStandIn(request, [
      { createOrReplace: { ...sent[0], submissionStatus: "declined" } },
    ]);
    await page.reload();
    await expect(entry).toContainText("Declined");
  });
});

test("the editors get one email for everything a director sends in a sitting", async ({
  page,
  request,
}, testInfo) => {
  await withDirector(testInfo, request, "emails", async (me) => {
    /** The editor's emails about the event with this title. */
    const emailsAbout = async (title: string) => {
      const search = await request.get(`${MAILPIT_URL}/api/v1/search`, {
        params: { query: `to:"${EDITOR}" subject:"${title}"` },
      });
      return ((await search.json()) as { messages: { ID: string; Subject: string }[] }).messages;
    };
    const arrives = (title: string) =>
      expect
        .poll(async () => (await emailsAbout(title)).length, {
          message: `an email to the editor about "${title}"`,
          timeout: 15_000,
        })
        .toBe(1);

    await signIn(page, me.email, FORM);
    const [first, second, third] = ["first", "second", "third"].map((n) => titleFor(testInfo, n));
    await sendEvent(page, first);
    await arrives(first);
    const [email] = await emailsAbout(first);
    expect(email.Subject).toBe(`An event is waiting for an editor: ${first}`);
    const { Text } = (await (
      await request.get(`${MAILPIT_URL}/api/v1/message/${email.ID}`)
    ).json()) as { Text: string };
    expect(Text).toMatch(/Sent by +Sam Rivers, the venue's director\r?\n/);

    // Another one, half a minute later as the pace has it: the first is still waiting.
    await setPace(me.id);
    await sendEvent(page, second);

    // The editors deal with both, and the next one emails them again.
    const waiting = await sentBy(request, me.id);
    expect(waiting.map((event) => event.title)).toEqual([first, second]);
    await writeToStandIn(
      request,
      waiting.map((event) => ({ createOrReplace: { ...event, submissionStatus: "declined" } })),
    );
    await setPace(me.id);
    await sendEvent(page, third);
    await arrives(third);
    // It was sent after the second, so an email about that one would be here by now.
    expect(await emailsAbout(second)).toEqual([]);
  });
});

test("the server refuses another venue, a removed link and an ended membership, and My Account drops the card", async ({
  page,
  request,
}, testInfo) => {
  await withDirector(testInfo, request, "refused", async (me) => {
    const main = page.getByRole("main");
    const venueField = main.locator('input[name="venue"]');
    /** Sends the form as it is, and expects this refusal with nothing saved or counted. */
    const refused = async (message: string) => {
      await send(page);
      await expect(main.getByRole("alert")).toHaveText(message);
      expect(await sentBy(request, me.id)).toEqual([]);
      const { count } = await adminClient()
        .from("gig_submissions")
        .select("id", { count: "exact", head: true })
        .eq("profile_id", me.id);
      expect(count).toBe(0);
    };
    /** What they find now: no card on My Account, and the reason in place of the form. */
    const noWayIn = async (message: string) => {
      await openAccount(page);
      await expect(venueCard(page)).toHaveCount(0);
      await expect(page.getByRole("link", { name: /Add an event/ })).toHaveCount(0);
      await page.goto(FORM);
      await expect(main).toContainText(message);
      await expect(main.getByLabel("Title")).toHaveCount(0);
    };

    // Another venue's id in the form, one that's on the website.
    await signIn(page, me.email, FORM);
    await fillInEvent(page, titleFor(testInfo, "refused"));
    await venueField.evaluate((input: HTMLInputElement, id) => (input.value = id), JUKE_JOINT.id);
    await refused(VENUE_EVENT_MESSAGES.notDirector);
    // That venue's own form is closed to them too.
    await page.goto(`/account/venues/${JUKE_JOINT.id}/events/new`);
    await expect(main).toContainText(VENUE_EVENT_MESSAGES.notDirector);
    await expect(main.getByLabel("Title")).toHaveCount(0);

    // An administrator removes the link while the form is open.
    await page.goto(FORM);
    await fillInEvent(page, titleFor(testInfo, "refused"));
    await unlinkVenues(request, ADMINISTRATOR, me.email);
    await refused(VENUE_EVENT_MESSAGES.notDirector);
    await noWayIn(VENUE_EVENT_MESSAGES.notDirector);

    // Linked again, but their membership ends while the form is open.
    await linkVenue(request, ADMINISTRATOR, me.email, VENUE.id);
    await page.goto(FORM);
    await fillInEvent(page, titleFor(testInfo, "refused"));
    await setMembership(me.id, "individual", -1);
    await refused(VENUE_EVENT_MESSAGES.renew);
    await noWayIn(VENUE_EVENT_MESSAGES.renew);
    await expect(main.getByRole("link", { name: "Renew your membership" })).toHaveAttribute(
      "href",
      "/join",
    );

    // Active again, at another level: any level directs venues.
    await setMembership(me.id, "artist", 90);
    await page.goto(FORM);
    await expect(main.getByLabel("Title")).toBeVisible();
  });
});

test("a director's events have limits of their own, apart from the member's gigs", async ({
  page,
  request,
}, testInfo) => {
  await withDirector(testInfo, request, "limits", async (me) => {
    const main = page.getByRole("main");
    const waiting = (count: number, directorOf: string | null) =>
      Array.from({ length: count }, (_, n) => ({
        createOrReplace: waitingDraft(
          me.id,
          titleFor(testInfo, `${directorOf ? "event" : "gig"} ${n + 1}`),
          directorOf,
        ),
      }));

    // Their own gigs are at both of their limits: an event at their venue still goes.
    await writeToStandIn(request, waiting(PENDING_GIGS_MAX, null));
    await setPace(me.id, { own: GIGS_PER_DAY, atVenue: VENUE_EVENTS_PER_DAY - 1 });
    await signIn(page, me.email, FORM);
    await sendEvent(page, titleFor(testInfo, "the last today"));

    // That was the day's last for the venue.
    await setPace(me.id, { atVenue: VENUE_EVENTS_PER_DAY });
    const next = titleFor(testInfo, "one too many");
    await fillInEvent(page, next);
    await send(page);
    await expect(main.getByRole("alert")).toHaveText(VENUE_EVENT_MESSAGES.dayFull);

    // Another day, but as many are waiting as may at one time.
    await setPace(me.id);
    await writeToStandIn(request, waiting(PENDING_VENUE_EVENTS_MAX - 1, VENUE.id));
    await send(page);
    await expect(main.getByRole("alert")).toHaveText(VENUE_EVENT_MESSAGES.pendingFull);
    await page.goto(FORM);
    await expect(main).toContainText(VENUE_EVENT_MESSAGES.pendingFull);
    await expect(main.getByLabel("Title")).toHaveCount(0);
    expect(await sentBy(request, me.id)).toHaveLength(PENDING_GIGS_MAX + PENDING_VENUE_EVENTS_MAX);
  });
});
