import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { FIXTURE_PASSWORD } from "./support/member-files";
import { SUPABASE_URL, secretKey } from "./support/supabase-auth";

// The members screen (backlog A-1) against the local stack, with the synthetic fixture staff. Each
// test makes members of its own (through the service role, as the payment webhook would record
// their memberships), all with one last name nobody else has, so a search for it lists exactly
// them whatever else is in the database, and deletes them when it's done.
const ADMIN = "avery.collins@example.com";
const MANAGER = "jordan.ellis@example.com";
const MODERATOR = "dale.ramsey@example.com";
const LIST = "/admin/members";
const ADDRESS_PREFIX = "admin-members.";
const DAY = 24 * 60 * 60 * 1000;

const NO_SESSION = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = (): SupabaseClient => createClient(SUPABASE_URL, secretKey(), NO_SESSION);

// What this worker's tests made, deleted when they're done. Only these: tests in other workers may
// still be using theirs.
const made: string[] = [];

test.afterAll(async () => {
  const db = admin();
  for (const id of made) await db.auth.admin.deleteUser(id);
});

type Membership = {
  first: string;
  level: "individual" | "band" | "business" | "sponsor" | null;
  /** Days from now until expires_at (negative: lapsed); null: never paid. */
  expiresInDays: number | null;
  autoRenew?: boolean;
};

/** Makes the members, all with the last name `lastName`, and returns their addresses by first name. */
async function makeMembers(
  testInfo: TestInfo,
  lastName: string,
  memberships: Membership[],
): Promise<Record<string, string>> {
  const db = admin();
  const emails: Record<string, string> = {};
  for (const { first, level, expiresInDays, autoRenew = false } of memberships) {
    const email = `${ADDRESS_PREFIX}${testInfo.project.name}.${randomBytes(4).toString("hex")}@example.com`;
    const { data, error } = await db.auth.admin.createUser({
      email,
      email_confirm: true,
      user_metadata: { first_name: first, last_name: lastName },
    });
    expect(error, `making ${first}: ${error?.message}`).toBeNull();
    const id = data.user!.id;
    made.push(id);
    if (expiresInDays !== null) {
      // The sign-up trigger has made the profile.
      const expiresAt = new Date(Date.now() + expiresInDays * DAY);
      const { error: updateError } = await db
        .from("profiles")
        .update({
          level,
          expires_at: expiresAt.toISOString(),
          status: expiresInDays <= 0 ? "lapsed" : expiresInDays <= 30 ? "expiring" : "active",
          auto_renew: autoRenew,
          joined_at: new Date(expiresAt.getTime() - 3 * 365 * DAY).toISOString(),
        })
        .eq("id", id);
      expect(updateError, `recording ${first}'s membership`).toBeNull();
    }
    emails[first] = email;
  }
  return emails;
}

/** A last name of this test's own: letters only, so the search finds it as one word. */
const lastNameOf = (testInfo: TestInfo) =>
  `Zz${testInfo.project.name}${randomBytes(3).toString("hex").replace(/\d/g, "q")}`;

async function signIn(page: Page, email: string, path = LIST) {
  await page.goto(`/sign-in?next=${encodeURIComponent(path)}`);
  const form = page.getByRole("region", { name: "Sign in with a password" });
  await form.getByLabel("Email address").fill(email);
  await form.getByLabel("Password").fill(FIXTURE_PASSWORD);
  await form.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(new RegExp(`${path.replace(/[?]/g, "\\?")}$`));
}

/** The names in the member list, in order. */
const listedNames = (page: Page) =>
  page.getByRole("table", { name: "Member list" }).getByRole("rowheader").allTextContents();

test("a visitor is sent to sign in first, for the list and for its export", async ({ page }) => {
  await page.goto(`${LIST}?status=lapsed`);
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fadmin%2Fmembers%3Fstatus%3Dlapsed$/);

  const response = await page.request.get(`${LIST}/export`, { maxRedirects: 0 });
  expect(response.status()).toBe(307);
  // The proxy answers before the route does (lib/supabase/proxy.ts); the route itself would too.
  expect(response.headers()["location"]).toMatch(/\/sign-in\?next=%2Fadmin%2Fmembers%2Fexport$/);
});

test("staff without the Administrator or Membership Manager role get neither the list nor the export", async ({
  page,
}) => {
  await signIn(page, MODERATOR);

  const main = page.getByRole("main");
  await expect(main).toContainText(
    "Only administrators and membership managers can see the member list.",
  );
  await expect(main.getByRole("table")).toHaveCount(0);
  await expect(main.getByRole("search")).toHaveCount(0);

  const response = await page.request.get(`${LIST}/export`);
  expect(response.status()).toBe(403);
  const body = await response.text();
  expect(body).toContain("Only administrators and membership managers");
  expect(body).not.toContain("@example.com");
});

test("a membership manager finds members, filters them, sees the totals and exports the list", async ({
  page,
}, testInfo) => {
  const lastName = lastNameOf(testInfo);
  await makeMembers(testInfo, lastName, [
    { first: "Ada", level: "band", expiresInDays: 200 },
    { first: "Bo", level: "individual", expiresInDays: 10, autoRenew: true },
    { first: "Cy", level: "band", expiresInDays: -20 },
    // Members write their own names: one that a spreadsheet would run as a formula.
    { first: "=SUM(1)", level: null, expiresInDays: null },
  ]);
  await signIn(page, MANAGER);

  await expect(page.getByRole("heading", { level: 1, name: "Members" })).toBeVisible();
  const totals = page.getByRole("table", { name: "Members by level and status" });
  await expect(totals.getByRole("rowheader")).toHaveText([
    "Individual",
    "Band",
    "Business",
    "Sponsor",
    "All levels",
  ]);

  // On a phone the list scrolls sideways inside its own region: the page is no wider than the
  // screen, whatever the columns out of view hold (such as the "none" for screen readers in the
  // never-paid member's empty cells).
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - Math.round(window.visualViewport!.width),
  );
  expect(overflow).toBeLessThanOrEqual(0);

  // The search finds this test's members, and only them.
  const search = page.getByRole("search", { name: "Members" });
  const showMembers = () => search.getByRole("button", { name: "Show members" }).click();
  await search.getByRole("searchbox", { name: "Search" }).fill(lastName.toLowerCase());
  await showMembers();
  await expect(page).toHaveURL(new RegExp(`${LIST}\\?q=${lastName.toLowerCase()}`));
  await expect.poll(() => listedNames(page)).toHaveLength(4);
  const table = page.getByRole("table", { name: "Member list" });
  const row = (first: string) => table.getByRole("row").filter({ hasText: `${first} ${lastName}` });
  await expect(row("Ada")).toContainText("BandActive");
  await expect(row("Bo")).toContainText("Expiring soon");
  await expect(row("Bo")).toContainText("Renews by itself");
  await expect(row("Cy")).toContainText("Lapsed");
  await expect(row("=SUM(1)")).toContainText("Never paid");

  // Filters narrow it down, and keep the search.
  await search.getByRole("combobox", { name: "Level" }).selectOption({ label: "Band" });
  await showMembers();
  await expect.poll(() => listedNames(page)).toEqual([`Ada ${lastName}`, `Cy ${lastName}`]);
  await expect(page.getByText(/^Showing 2 of \d+ members\.$/)).toBeVisible();
  await search.getByRole("combobox", { name: "Status" }).selectOption({ label: "Lapsed" });
  await showMembers();
  await expect.poll(() => listedNames(page)).toEqual([`Cy ${lastName}`]);

  // The export holds what the list shows.
  await search.getByRole("combobox", { name: "Status" }).selectOption({ label: "All statuses" });
  await search.getByRole("combobox", { name: "Level" }).selectOption({ label: "All levels" });
  await showMembers();
  await expect.poll(() => listedNames(page)).toHaveLength(4);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("link", { name: /^Export CSV/ }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^obs-members-\d{4}-\d{2}-\d{2}\.csv$/);
  const csv = await readFile((await download.path())!, "utf8");
  const [header, ...rows] = csv
    .replace(/^\uFEFF/, "")
    .trimEnd()
    .split("\r\n");
  expect(header).toBe(
    '"First name","Last name","Email","Phone","Level","Status","Expires","Auto-renew","Joined"',
  );
  expect(rows.map((line) => line.split(",").slice(0, 2).join(",")).sort()).toEqual([
    `"'=SUM(1)","${lastName}"`,
    `"Ada","${lastName}"`,
    `"Bo","${lastName}"`,
    `"Cy","${lastName}"`,
  ]);
  const bo = rows.find((line) => line.startsWith('"Bo"'));
  expect(bo).toContain('"Individual","Expiring soon"');
  expect(bo).toContain('"Yes"');

  // "Show everyone" clears the search and the filters.
  await page.getByRole("link", { name: "Show everyone" }).click();
  await expect(page).toHaveURL(new RegExp(`${LIST}$`));
  await expect(search.getByRole("searchbox", { name: "Search" })).toHaveValue("");
});

test("an administrator sees the list too", async ({ page }) => {
  await signIn(page, ADMIN, `${LIST}?status=active`);

  await expect(page.getByRole("table", { name: "Member list" })).toBeVisible();
  await expect(page.getByRole("search", { name: "Members" }).getByLabel("Status")).toHaveValue(
    "active",
  );
  await expect(
    page
      .getByRole("navigation", { name: "Admin" })
      .getByRole("link", { name: "Members", exact: true }),
  ).toHaveAttribute("aria-current", "page");
});
