import { createHash, randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type APIRequestContext, type Page, type TestInfo } from "@playwright/test";
import { sentMessage, VOLUNTEER_MESSAGES } from "../lib/volunteer/signup-state";
import { ABOUT_PAGE, AUTHOR, BOARD } from "./fixtures/sanity-content.mts";
import { VOLUNTEER_COORDINATOR } from "./fixtures/sanity-site-settings.mts";
import { MAILPIT_URL } from "./support/mailpit";
import { secretKey, SUPABASE_URL } from "./support/supabase-auth";

// The About & Volunteer page (backlog P-5), from the e2e stand-in for Sanity
// (e2e/fixtures/sanity-content.mts): the board from People, then the volunteer form, which emails
// each sign-up to the volunteer coordinator's address in Site settings
// (e2e/fixtures/sanity-site-settings.mts), and Mailpit catches it. The desktop and phone (390px)
// runs share the coordinator's inbox, so each test signs up with its own name and address, the
// project's name in it, and looks only for its own email.
//
// A sign-up goes only a few seconds after the page appeared (MIN_SECONDS_TO_SIGN_UP), so the tests
// wait that long before sending one. Each sign-up that goes is recorded for the daily limits
// (volunteer_signups), and the site-wide limit counts every sign-up on the stack for a day, so
// each test takes its own records back off afterwards, and deletes its emails.

const PATH = `/${ABOUT_PAGE.slug}`;

// Nothing leaves the machine: the board photo's Sanity CDN address fails at once, as if offline.
// Loopback stays open for the site, the stand-in, Supabase and Mailpit.
test.beforeEach(async ({ context }) => {
  await context.route(
    (url) => url.hostname !== "localhost" && url.hostname !== "127.0.0.1",
    (route) => route.abort(),
  );
});

/** How long after the page appears a sign-up may go (MIN_SECONDS_TO_SIGN_UP), plus a margin. */
const TYPING_TIME_MS = 3_300;

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

type Volunteer = { name: string; email: string };

/** The volunteers the running test signed up as, whose records and emails it deletes afterwards. */
let volunteers: Volunteer[] = [];

function volunteerFor(testInfo: TestInfo, label: string): Volunteer {
  const tag = randomBytes(3).toString("hex");
  const volunteer = {
    name: `E2E Jo Ames ${tag}`,
    email: `volunteer-signup.${testInfo.project.name}.${label}.${tag}@example.com`,
  };
  volunteers.push(volunteer);
  return volunteer;
}

const signups = () =>
  createClient(SUPABASE_URL, secretKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  }).from("volunteer_signups");

/** How many sign-ups from this address are recorded for today's limits. */
async function recordedSignups(email: string): Promise<number> {
  const { count, error } = await signups()
    .select("id", { count: "exact", head: true })
    .eq("email_hash", sha256(email.toLowerCase()));
  expect(error).toBeNull();
  return count ?? 0;
}

/** Mailpit's search for the coordinator's emails about `volunteer`'s sign-up. */
const aboutVolunteer = (volunteer: Volunteer) => ({
  query: `to:"${VOLUNTEER_COORDINATOR}" subject:"${volunteer.name}"`,
});

type MessageSummary = { ID: string; Subject: string };

/** The emails Mailpit holds for the coordinator about `volunteer`'s sign-up. */
async function emailsAbout(
  request: APIRequestContext,
  volunteer: Volunteer,
): Promise<MessageSummary[]> {
  const response = await request.get(`${MAILPIT_URL}/api/v1/search`, {
    params: aboutVolunteer(volunteer),
  });
  expect(response.ok(), `Mailpit at ${MAILPIT_URL} should answer`).toBe(true);
  return ((await response.json()) as { messages: MessageSummary[] }).messages;
}

test.afterEach(async ({ request }) => {
  const done = volunteers;
  volunteers = [];
  for (const volunteer of done) {
    const response = await request.delete(`${MAILPIT_URL}/api/v1/search`, {
      params: aboutVolunteer(volunteer),
    });
    expect(response.ok(), `Mailpit at ${MAILPIT_URL} should answer`).toBe(true);
  }
  if (done.length === 0) return;
  const { error } = await signups()
    .delete()
    .in(
      "email_hash",
      done.map((volunteer) => sha256(volunteer.email.toLowerCase())),
    );
  expect(error).toBeNull();
});

const signupForm = (page: Page) => page.getByRole("region", { name: ABOUT_PAGE.formHeading });

/** Waits until a sign-up may go: a few seconds after the page appeared at `shownAt`. */
async function waitToSend(page: Page, shownAt: number) {
  const wait = TYPING_TIME_MS - (Date.now() - shownAt);
  if (wait > 0) await page.waitForTimeout(wait);
}

/** The page fits the screen: nothing makes it scroll sideways (the phone project is 390px). */
async function expectNoSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, "pixels the page is wider than the screen").toBeLessThanOrEqual(0);
}

/** Everything the server sends for a page: its HTML, and the RSC payload a navigation fetches. */
async function everythingSent(request: APIRequestContext, path: string): Promise<string> {
  const html = await request.get(path);
  const rsc = await request.get(path, { headers: { RSC: "1" } });
  expect(html.status()).toBe(200);
  expect(rsc.status()).toBe(200);
  return `${await html.text()}\n${await rsc.text()}`;
}

test("About & Volunteer lists the board in order, then offers the volunteer form", async ({
  page,
  request,
}) => {
  await page.goto(PATH);
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1 })).toHaveText(ABOUT_PAGE.title);
  await expect(main).toContainText(ABOUT_PAGE.text);

  const board = main.getByRole("region", { name: ABOUT_PAGE.boardHeading });
  const people = board.getByRole("listitem");
  await expect(people.getByRole("heading", { level: 3 })).toHaveText(
    BOARD.map((person) => person.name),
  );
  await expect(people.nth(0)).toContainText(BOARD[0].role);
  await expect(people.nth(0)).toContainText(BOARD[0].bio ?? "");
  await expect(people.nth(0).getByRole("img", { name: BOARD[0].name })).toBeAttached();
  await expect(people.nth(2)).toContainText(BOARD[2].role);
  // In People, but not on the board.
  await expect(board).not.toContainText(AUTHOR.name);

  const form = signupForm(page);
  await expect(form).toContainText(ABOUT_PAGE.formIntro);
  const ways = form.getByRole("group", { name: "I can help with… (optional)" });
  await expect(ways.getByRole("checkbox")).toHaveCount(ABOUT_PAGE.helpOptions.length);
  for (const option of ABOUT_PAGE.helpOptions) {
    await expect(ways.getByRole("checkbox", { name: option })).not.toBeChecked();
  }
  await expect(form.getByRole("button", { name: "Sign me up" })).toBeVisible();
  await expectNoSidewaysScroll(page);

  // Visitors never see where sign-ups go.
  expect(await everythingSent(request, PATH)).not.toContain(VOLUNTEER_COORDINATOR);
});

test("a visitor signs up to volunteer, and the coordinator gets it by email and replies to them", async ({
  page,
  request,
}, testInfo) => {
  const volunteer = volunteerFor(testInfo, "new");
  // The Server Function's answers, which mustn't hold the coordinator's address.
  const answers: Promise<string>[] = [];
  page.on("response", (response) => {
    if (response.request().method() === "POST" && new URL(response.url()).pathname === PATH) {
      answers.push(response.text());
    }
  });

  await page.goto(PATH);
  const shownAt = Date.now();
  const form = signupForm(page);
  const send = form.getByRole("button", { name: "Sign me up" });
  const name = form.getByRole("textbox", { name: "Your name" });
  const email = form.getByRole("textbox", { name: "Your email address" });
  const note = form.getByRole("textbox", { name: "Anything else? (optional)" });
  const festival = form.getByRole("checkbox", { name: ABOUT_PAGE.helpOptions[2] });

  // Each problem shows on its field, and what was typed and ticked stays.
  await send.click();
  await expect(name).toHaveAccessibleDescription(VOLUNTEER_MESSAGES.nameMissing);
  await expect(name).toHaveAttribute("aria-invalid", "true");
  await name.fill(volunteer.name);
  await email.fill("jo.ames");
  await festival.check();
  await send.click();
  await expect(email).toHaveAccessibleDescription(
    `The volunteer coordinator replies to this address. ${VOLUNTEER_MESSAGES.emailInvalid}`,
  );
  await expect(name).not.toHaveAttribute("aria-invalid");
  await expect(name).toHaveValue(volunteer.name);
  await expect(festival).toBeChecked();
  expect(await recordedSignups(volunteer.email)).toBe(0);

  await email.fill(volunteer.email);
  const words = `Free on Thursdays. (${randomBytes(3).toString("hex")})`;
  await note.fill(`${words}\nMy band: https://music.example.com/jo`);
  await waitToSend(page, shownAt);
  await send.click();
  await expect(form.getByRole("status")).toHaveText(sentMessage(volunteer.email));
  await expect(form.getByRole("alert")).toHaveCount(0);
  await expect(name).toHaveValue("");
  await expect(festival).not.toBeChecked();
  await expectNoSidewaysScroll(page);

  await expect
    .poll(async () => (await emailsAbout(request, volunteer)).length, {
      message: `the sign-up's email to ${VOLUNTEER_COORDINATOR}`,
      timeout: 15_000,
    })
    .toBe(1);
  const [summary] = await emailsAbout(request, volunteer);
  expect(summary.Subject).toBe(`Volunteer sign-up: ${volunteer.name}`);
  const message = (await (
    await request.get(`${MAILPIT_URL}/api/v1/message/${summary.ID}`)
  ).json()) as {
    From: { Name: string };
    To: { Address: string }[];
    ReplyTo: { Address: string }[];
    Text: string;
    HTML: string;
  };
  expect(message.From.Name).toBe("Ozark Blues Society");
  expect(message.To.map((each) => each.Address)).toEqual([VOLUNTEER_COORDINATOR]);
  expect(message.ReplyTo.map((each) => each.Address)).toEqual([volunteer.email]);
  // Each line of the text part, its spaces collapsed: the details are laid out as a table.
  const lines = message.Text.split("\n").map((line) => line.replace(/\s+/g, " ").trim());
  expect(lines).toContain(`Can help with ${ABOUT_PAGE.helpOptions[2]}`);
  expect(message.Text).toContain(words);
  expect(message.Text).toContain(
    `We haven't checked that this address belongs to ${volunteer.name}`,
  );
  expect(message.Text).toContain(`volunteer form on http://localhost:`);
  expect(message.Text).toContain(PATH);
  // The link in the note is text, not a link.
  expect(message.HTML).not.toContain('href="https://music.example.com');
  expect(message.Text.replaceAll(String.fromCodePoint(0x2060), "")).toContain(
    "My band: https://music.example.com/jo",
  );
  expect(await recordedSignups(volunteer.email)).toBe(1);

  expect(answers).toHaveLength(3);
  expect((await Promise.all(answers)).join("\n")).not.toContain(VOLUNTEER_COORDINATOR);
});

test("a volunteer signs up from the keyboard, which never reaches the hidden field", async ({
  page,
  request,
}, testInfo) => {
  const volunteer = volunteerFor(testInfo, "keyboard");
  await page.goto(PATH);
  const shownAt = Date.now();
  const form = signupForm(page);

  await form.getByRole("textbox", { name: "Your name" }).focus();
  await page.keyboard.type(volunteer.name);
  await page.keyboard.press("Tab");
  await expect(form.getByRole("textbox", { name: "Your email address" })).toBeFocused();
  await page.keyboard.type(volunteer.email);
  await page.keyboard.press("Tab");
  const door = form.getByRole("checkbox", { name: ABOUT_PAGE.helpOptions[0] });
  await expect(door).toBeFocused();
  await page.keyboard.press("Space");
  await expect(door).toBeChecked();
  for (const option of ABOUT_PAGE.helpOptions.slice(1)) {
    await page.keyboard.press("Tab");
    await expect(form.getByRole("checkbox", { name: option })).toBeFocused();
  }
  await page.keyboard.press("Tab");
  await expect(form.getByRole("textbox", { name: "Anything else? (optional)" })).toBeFocused();
  await page.keyboard.press("Tab");
  const send = form.getByRole("button", { name: "Sign me up" });
  await expect(send).toBeFocused();
  await waitToSend(page, shownAt);
  await page.keyboard.press("Enter");

  await expect(form.getByRole("status")).toHaveText(sentMessage(volunteer.email));
  await expect
    .poll(async () => (await emailsAbout(request, volunteer)).length, {
      message: `the sign-up's email to ${VOLUNTEER_COORDINATOR}`,
      timeout: 15_000,
    })
    .toBe(1);
});

test("sends nothing for what fills in the hidden field, though it says the sign-up went", async ({
  page,
  request,
}, testInfo) => {
  const volunteer = volunteerFor(testInfo, "trap");
  await page.goto(PATH);
  const shownAt = Date.now();
  const form = signupForm(page);
  await form.getByRole("textbox", { name: "Your name" }).fill(volunteer.name);
  await form.getByRole("textbox", { name: "Your email address" }).fill(volunteer.email);
  await page.locator('input[name="website"]').fill("https://spam.example", { force: true });
  await waitToSend(page, shownAt);
  await form.getByRole("button", { name: "Sign me up" }).click();

  await expect(form.getByRole("status")).toHaveText(sentMessage(volunteer.email));
  expect(await recordedSignups(volunteer.email)).toBe(0);
  expect(await emailsAbout(request, volunteer)).toEqual([]);
});
