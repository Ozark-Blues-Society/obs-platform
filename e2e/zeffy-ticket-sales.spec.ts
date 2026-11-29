import { expect, test, type Browser, type Page } from "@playwright/test";
import { EDITOR, FIXTURE_PASSWORD } from "./support/member-files";

// The list of the Society's ticket sales on Zeffy, behind the event's Zeffy ticket sale field in
// the Content Studio (backlog Z-1), against the local Supabase stack and its synthetic fixture
// members (scripts/fixtures/members.mts). The Studio can't open an event here (there's no Sanity
// project), so this checks who gets the list, with real website sign-ins. The app server has no
// Zeffy key (playwright.config.ts): editors and administrators hear that Zeffy isn't connected.
const TICKET_SALES = "/api/zeffy/campaigns";
const ADMIN = "avery.collins@example.com";
const MEMBERSHIP_MANAGER = "jordan.ellis@example.com";
const MEMBER = "rosa.delgado@example.com";

async function signIn(page: Page, email: string) {
  await page.goto("/sign-in?next=%2Faccount");
  const form = page.getByRole("region", { name: "Sign in with a password" });
  await form.getByLabel("Email address").fill(email);
  await form.getByLabel("Password").fill(FIXTURE_PASSWORD);
  await form.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/account$/);
}

/** Asks for the list as `email`, signed in in a browser of their own. */
async function askAs(browser: Browser, email: string) {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await signIn(page, email);
    return await ask(page);
  } finally {
    await context.close();
  }
}

/** Asks for the list with the page's sign-in, if any, as the Studio does. */
async function ask(page: Page) {
  const response = await page.request.get(TICKET_SALES);
  // For one person, at one moment: never kept by a browser or a CDN.
  expect(response.headers()["cache-control"]).toBe("private, no-store");
  return { status: response.status(), body: (await response.json()) as unknown };
}

test("a visitor is asked to sign in to the website", async ({ page }) => {
  expect(await ask(page)).toEqual({ status: 401, body: { problem: "sign-in" } });
});

test("members without the Editor or Administrator role don't get the list", async ({ browser }) => {
  for (const email of [MEMBER, MEMBERSHIP_MANAGER]) {
    expect(await askAs(browser, email), email).toEqual({
      status: 403,
      body: { problem: "not-editor" },
    });
  }
});

test("editors and administrators hear that Zeffy isn't connected", async ({ browser }) => {
  for (const email of [EDITOR, ADMIN]) {
    expect(await askAs(browser, email), email).toEqual({
      status: 503,
      body: { problem: "not-connected" },
    });
  }
});
