import { randomBytes } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";
import { BASELINE_KEY } from "../lib/join/thanks";
import { ZEFFY_MANAGE_PAYMENT_URL } from "../lib/zeffy/manage-payment";
import { MEMBERSHIP_FORM_URL, SPONSOR_FORM_URL } from "./fixtures/sanity-site-settings.mts";
import { openSharedPreviewLink } from "./support/sanity";
import { secretKey, SUPABASE_URL } from "./support/supabase-auth";

// Membership Benefits & Join (backlog M-4) and the thank-you page after paying, against the local
// Supabase stack and the e2e stand-in for Sanity, whose Site settings hold three benefits and
// made-up addresses for the Society's Zeffy membership form and its sponsor form
// (e2e/fixtures/sanity-site-settings.mts).
//
// Nothing reaches Zeffy, or any other host: each test refuses every request that would leave this
// machine, and answers the form's address with a stand-in page. A test records a payment the way
// the payment webhook (M-5) leaves it: by writing the member's level, end date and auto-renew with
// the service role.
//
// Each test makes the member it needs and deletes them afterwards. The addresses carry the browser
// project's name, so the desktop and phone runs never share a member.

const ADDRESS_PREFIX = "join.";
const PASSWORD = "join-e2e-only";
const DAY = 24 * 60 * 60 * 1000;
/** The levels to choose from (decision 0041). Sponsor has a section of its own. */
const LEVELS = [
  { title: "Individual", price: "$30" },
  { title: "Artist", price: "$50" },
] as const;

type Level = "individual" | "artist" | "sponsor";
/** `autoRenew`: it renews by itself each year. Off unless a test says so. */
type Membership = { level: Level | null; expiresAt: string | null; autoRenew?: boolean };
type TestMember = { id: string; email: string };

/**
 * Refuses every request that would leave this machine, and answers the Zeffy membership form's
 * address with a stand-in page. Returns the requests that were on their way to Zeffy.
 */
async function keepOffline(page: Page): Promise<string[]> {
  const toZeffy: string[] = [];
  await page.route(
    (url) => url.hostname !== "localhost" && url.hostname !== "127.0.0.1",
    async (route) => {
      const url = route.request().url();
      if (/(^|\.)zeffy\.com$/.test(new URL(url).hostname)) toZeffy.push(url);
      if (url === MEMBERSHIP_FORM_URL) {
        await route.fulfill({
          contentType: "text/html",
          body: "<!doctype html><title>Zeffy stand-in</title><h1>Zeffy stand-in</h1>",
        });
      } else {
        await route.abort();
      }
    },
  );
  return toZeffy;
}

function adminClient(): SupabaseClient {
  return createClient(SUPABASE_URL, secretKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Deletes the members whose address starts with `prefix`, with their profiles. */
async function deleteMembers(admin: SupabaseClient, prefix: string) {
  const { data, error } = await admin.from("profiles").select("id").like("email", `${prefix}%`);
  expect(error).toBeNull();
  for (const { id } of data ?? []) {
    const { error: deleteError } = await admin.auth.admin.deleteUser(id);
    expect(deleteError).toBeNull();
  }
}

/** Writes a member's level, end date and auto-renew, as the payment webhook (M-5) does. */
async function recordMembership(admin: SupabaseClient, id: string, membership: Membership) {
  const { error } = await admin
    .from("profiles")
    .update({
      level: membership.level,
      expires_at: membership.expiresAt,
      auto_renew: membership.autoRenew ?? false,
    })
    .eq("id", id);
  expect(error).toBeNull();
}

/**
 * Runs `body` with a new member who has this membership, and deletes them afterwards, with any an
 * earlier run of the same test left behind.
 */
async function withMember(
  testInfo: TestInfo,
  name: string,
  membership: Membership,
  body: (member: TestMember, admin: SupabaseClient) => Promise<void>,
) {
  const admin = adminClient();
  const prefix = `${ADDRESS_PREFIX}${testInfo.project.name}.${name}.`;
  await deleteMembers(admin, prefix);
  try {
    const email = `${prefix}${randomBytes(4).toString("hex")}@example.com`;
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password: PASSWORD,
      email_confirm: true,
      user_metadata: { first_name: "Lee", last_name: "Hollis" },
    });
    expect(error).toBeNull();
    const id = data.user!.id;
    // The sign-up trigger has made the profile.
    await recordMembership(admin, id, membership);
    await body({ id, email }, admin);
  } finally {
    await deleteMembers(admin, prefix);
  }
}

/** Signs in with a password and comes back to `path`. */
async function signIn(page: Page, email: string, path: string) {
  await page.goto(`/sign-in?next=${encodeURIComponent(path)}`);
  const form = page.getByRole("region", { name: "Sign in with a password" });
  await form.getByLabel("Email address").fill(email);
  await form.getByLabel("Password").fill(PASSWORD);
  await form.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(path);
}

/** "March 14, 2027": the day a timestamp falls on in the Society's time zone. */
const longDate = (timestamp: string) =>
  new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "America/Chicago" }).format(
    new Date(timestamp),
  );

/** The card for one membership level on the Join page. */
function levelCard(page: Page, title: string): Locator {
  return page
    .getByRole("region", { name: "Choose a membership" })
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { level: 3, name: title, exact: true }) });
}

/** The section with the Sponsor card, below the levels to choose from. */
const sponsorSection = (page: Page) => page.getByRole("region", { name: "Sponsor the Society" });

const STATUS_PATH = "/api/membership/status";
const inAYear = () => new Date(Date.now() + 365 * DAY).toISOString();

test.describe("the Join page", () => {
  test("lists the two levels, and Sponsor apart, with their prices and benefits, and asks visitors to sign in first", async ({
    page,
  }) => {
    const toZeffy = await keepOffline(page);
    await page.goto("/join");
    await expect(page.getByRole("heading", { level: 1, name: "Membership" })).toBeVisible();
    // Search results show the cheapest level's price, from the same list as the cards.
    await expect(page.locator('meta[name="description"]')).toHaveAttribute(
      "content",
      /: two levels from \$30 a year,/,
    );

    const signInFirst = page.getByRole("region", { name: "Sign in first" });
    await expect(signInFirst).toContainText("Pay with the same email you sign in with.");
    await expect(signInFirst.getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      "/sign-in?next=%2Fjoin",
    );

    // Said before anyone pays, as in the privacy policy and the terms (decision 0041).
    await expect(
      page
        .getByRole("region", { name: "Choose a membership" })
        .getByText(
          "Members must be 13 or over, and members under 18 need a parent’s or guardian’s permission.",
        ),
    ).toBeVisible();
    for (const { title, price } of LEVELS) {
      const card = levelCard(page, title);
      await expect(card).toHaveCount(1);
      await expect(card.getByText(price, { exact: true })).toBeVisible();
    }
    await expect(
      page.getByRole("region", { name: "Choose a membership" }).getByRole("heading", { level: 3 }),
    ).toHaveText(LEVELS.map(({ title }) => title));
    // The benefits from Site settings, each card building on one before it.
    const benefits = (title: string) => levelCard(page, title).getByRole("listitem");
    await expect(benefits("Individual")).toHaveText(["Post in the classifieds"]);
    await expect(levelCard(page, "Artist")).toContainText("Everything in Individual, plus:");
    await expect(benefits("Artist")).toHaveText(["Listing in the public Artist Directory"]);
    // A Sponsor isn't in the Artist Directory, so their card doesn't say they get what Artist does.
    const sponsor = sponsorSection(page);
    await expect(sponsor.getByRole("heading", { level: 3 })).toHaveText(["Sponsor"]);
    await expect(sponsor.getByText("$500", { exact: true })).toBeVisible();
    await expect(sponsor).toContainText("Everything in Individual, plus:");
    await expect(sponsor.getByRole("listitem")).toHaveText([
      "10% off paid Society events and other paid items",
    ]);

    // Nothing on the page loads anything from Zeffy.
    expect(toZeffy).toEqual([]);
  });

  test("each Join opens the Zeffy form and names the level to choose there", async ({ page }) => {
    const toZeffy = await keepOffline(page);
    await page.goto("/join");
    for (const { title } of LEVELS) {
      const card = levelCard(page, title);
      // Zeffy can't preselect a level, so every Join goes to the same form, and the card says
      // which option to choose on it: Zeffy names its rates like the levels (decision 0026).
      await expect(
        card.getByRole("link", { name: `Join as ${title} (opens Zeffy)` }),
      ).toHaveAttribute("href", MEMBERSHIP_FORM_URL);
      await expect(card).toContainText(`On Zeffy’s form, choose ${title}.`);
    }
    // Sponsors have their own form, with a rate for each sponsor tier.
    const sponsor = sponsorSection(page);
    await expect(
      sponsor.getByRole("link", { name: "Join as Sponsor (opens Zeffy)" }),
    ).toHaveAttribute("href", SPONSOR_FORM_URL);
    await expect(sponsor).toContainText("On Zeffy’s sponsor form, choose your tier.");
    await expect(page.getByText("Placeholder")).toHaveCount(0);
    expect(toZeffy).toEqual([]);

    await levelCard(page, "Artist")
      .getByRole("link", { name: /^Join as Artist/ })
      .click();
    await expect(page).toHaveURL(MEMBERSHIP_FORM_URL);
    await expect(page.getByRole("heading", { name: "Zeffy stand-in" })).toBeVisible();
    // The one request on its way to Zeffy was the form, answered here.
    expect(toZeffy).toEqual([MEMBERSHIP_FORM_URL]);
  });

  test("a link to the Sponsor section goes there, however late the levels come in", async ({
    page,
  }) => {
    await keepOffline(page);
    const sponsor = sponsorSection(page);
    const heading = sponsor.getByRole("heading", { level: 2 });
    /** The section starts near the top of the window, not at the bottom edge or below it. */
    const expectToBeThere = async () => {
      await expect(page).toHaveURL("/join#sponsor");
      await expect(sponsor.getByRole("heading", { level: 3 })).toBeVisible();
      await expect
        .poll(() => heading.evaluate((it) => it.getBoundingClientRect().top / window.innerHeight))
        .toBeLessThan(0.25);
      await expect(heading).toBeInViewport();
    };
    await page.goto("/join#sponsor");
    await expectToBeThere();

    // By the Sponsors page's button: the static part of the page shows at once, and the levels above
    // the section come half a second later.
    await page.route(/\/join(\?|$)/, async (route) => {
      const headers = route.request().headers();
      const isPrefetch = "next-router-prefetch" in headers;
      if (headers.rsc && !isPrefetch) await new Promise((done) => setTimeout(done, 500));
      await route.continue();
    });
    await page.goto("/sponsors");
    const button = page.getByRole("link", { name: "Join as a sponsor" });
    await button.click();
    await expectToBeThere();
    // The second time, Next.js shows the page it kept, first without its levels.
    await page.goBack();
    await button.click();
    await expectToBeThere();
  });

  test("shows a placeholder on the Sponsor card until there's a sponsor form, at any text size", async ({
    page,
  }, testInfo) => {
    // On the phone only, where the text size matters.
    test.skip(testInfo.project.name !== "phone", "Twice the text size: phone only");
    // A preview shows the fixtures' draft of Site settings, which has no sponsor form yet, as
    // before the Society's sponsor campaign is on Zeffy (decision 0026).
    const toZeffy = await keepOffline(page);
    await openSharedPreviewLink(page, "/join");
    const sponsor = sponsorSection(page);
    await expect(sponsor.getByText("Placeholder", { exact: true })).toBeVisible();
    await expect(sponsor.getByRole("link")).toHaveCount(0);
    await expect(
      levelCard(page, "Artist").getByRole("link", { name: "Join as Artist (opens Zeffy)" }),
    ).toHaveAttribute("href", MEMBERSHIP_FORM_URL);
    // At twice the text size, the placeholder still fits the card: in Figtree, and in the fallback
    // font, which can be wider (e2e/accessibility.spec.ts).
    for (const font of ["Figtree", "the fallback font"]) {
      if (font !== "Figtree") {
        await page.route(/\/_next\/static\/media\/[^/]+\.woff2$/, (route) => route.abort());
        await page.reload();
        await expect(sponsor.getByText("Placeholder", { exact: true })).toBeVisible();
      }
      await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
      const sideways = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(sideways, `the page scrolls sideways at twice the text size, in ${font}`).toBe(0);
    }
    expect(toZeffy).toEqual([]);
  });

  test("greets a signed-in member with the address to pay with and where their membership stands", async ({
    page,
  }, testInfo) => {
    await keepOffline(page);
    const expiresAt = new Date(Date.now() - 10 * DAY).toISOString();
    await withMember(testInfo, "lapsed", { level: "individual", expiresAt }, async ({ email }) => {
      await signIn(page, email, "/join");
      const note = page.getByRole("region", { name: "You’re signed in" });
      await expect(note).toContainText(`Pay with the same email you sign in with: ${email}.`);
      await expect(note).toContainText(
        `Your Individual membership ended on ${longDate(expiresAt)}. Choose a level below to renew it.`,
      );
      await expect(page.getByRole("region", { name: "Sign in first" })).toHaveCount(0);
      // Renewing is the same as joining.
      await expect(
        levelCard(page, "Individual").getByRole("link", { name: /^Join as Individual/ }),
      ).toHaveAttribute("href", MEMBERSHIP_FORM_URL);
    });
  });

  test("sends a lapsed member on auto-renew to Zeffy first, by way of My Account", async ({
    page,
  }, testInfo) => {
    const toZeffy = await keepOffline(page);
    const expiresAt = new Date(Date.now() - 3 * DAY).toISOString();
    const membership = { level: "artist", expiresAt, autoRenew: true } as const;
    await withMember(testInfo, "renewal-not-paid", membership, async ({ email }) => {
      await signIn(page, email, "/join");
      const note = page.getByRole("region", { name: "You’re signed in" });
      await expect(note).toContainText(
        `Your Artist membership ended on ${longDate(expiresAt)}. It was set to renew by itself, but the renewal payment hasn’t come through. Update your card on Zeffy first, with the link on My Account, and Zeffy tries the payment again. Choose a level below only if Zeffy has already cancelled the renewal.`,
      );
      // The website can't tell whether Zeffy has cancelled it, so they can still choose a level.
      await expect(
        levelCard(page, "Artist").getByRole("link", { name: /^Join as Artist/ }),
      ).toHaveAttribute("href", MEMBERSHIP_FORM_URL);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
        "no sideways scrolling",
      ).toBeLessThanOrEqual(0);

      // The link to Zeffy is there, first on their membership card.
      await note.getByRole("link", { name: "My Account" }).click();
      await expect(page).toHaveURL("/account");
      const card = page.getByRole("region", { name: "Your membership has ended" });
      await expect(card.getByRole("link").first()).toHaveAttribute(
        "href",
        ZEFFY_MANAGE_PAYMENT_URL,
      );
      expect(toZeffy).toEqual([]);
    });
  });
});

test.describe("the thank-you page", () => {
  test("shows a payment recorded while the member was on Zeffy as soon as they're back", async ({
    page,
  }, testInfo) => {
    const toZeffy = await keepOffline(page);
    await withMember(
      testInfo,
      "joined",
      { level: null, expiresAt: null },
      async ({ id, email }, admin) => {
        await signIn(page, email, "/join");
        await expect(page.getByRole("region", { name: "You’re signed in" })).toContainText(
          "Choose a level below to join.",
        );
        await levelCard(page, "Individual")
          .getByRole("link", { name: /^Join as Individual/ })
          .click();
        await expect(page).toHaveURL(MEMBERSHIP_FORM_URL);

        // The member pays, and the webhook records it before Zeffy sends them back.
        const expiresAt = inAYear();
        await recordMembership(admin, id, { level: "individual", expiresAt });
        await page.goto("/join/thanks");

        const status = page.getByRole("status");
        await expect(
          status.getByRole("heading", { name: "Your membership is confirmed" }),
        ).toBeVisible();
        await expect(status).toContainText(
          `Your Individual membership runs until ${longDate(expiresAt)}.`,
        );
        expect(toZeffy).toEqual([MEMBERSHIP_FORM_URL]);
      },
    );
  });

  test("shows the membership once the payment is recorded while it waits", async ({
    page,
  }, testInfo) => {
    await keepOffline(page);
    const ended = new Date(Date.now() - 10 * DAY).toISOString();
    await withMember(
      testInfo,
      "renewed",
      { level: "artist", expiresAt: ended },
      async ({ id, email }, admin) => {
        await signIn(page, email, "/join/thanks");
        const status = page.getByRole("status");
        await expect(status).toContainText("We’re checking for your payment.");
        // It's asking for the member's own status.
        const first = await page.waitForResponse((response) =>
          response.url().endsWith(STATUS_PATH),
        );
        expect(first.status()).toBe(200);
        expect(await first.json()).toEqual({ level: "artist", expiresAt: expect.any(String) });

        const expiresAt = inAYear();
        await recordMembership(admin, id, { level: "artist", expiresAt });
        await expect(
          status.getByRole("heading", { name: "Your membership is confirmed" }),
        ).toBeVisible({ timeout: 15_000 });
        await expect(status).toContainText(
          `Your Artist membership runs until ${longDate(expiresAt)}.`,
        );
      },
    );
  });

  test("says the confirmation will come by email after about a minute", async ({
    page,
  }, testInfo) => {
    await keepOffline(page);
    await withMember(testInfo, "waiting", { level: null, expiresAt: null }, async ({ email }) => {
      await signIn(page, email, "/account");
      await page.clock.install();
      const asked: string[] = [];
      page.on("request", (request) => {
        if (request.url().endsWith(STATUS_PATH)) asked.push(request.url());
      });
      await page.goto("/join/thanks");
      const status = page.getByRole("status");
      await expect(status).toContainText("We’re checking for your payment.");
      await page.waitForResponse((response) => response.url().endsWith(STATUS_PATH));

      await page.clock.fastForward("01:00");
      await expect(
        status.getByRole("heading", { name: "We’ll email you as soon as it’s confirmed." }),
      ).toBeVisible();
      // It has stopped asking.
      const count = asked.length;
      await page.clock.fastForward("01:00");
      await page.waitForTimeout(500);
      expect(asked).toHaveLength(count);
    });
  });

  test("keeps the confirmation when Sanity Live refreshes the page", async ({ page }, testInfo) => {
    await keepOffline(page);
    await withMember(
      testInfo,
      "refreshed",
      { level: null, expiresAt: null },
      async ({ id, email }, admin) => {
        await signIn(page, email, "/join");
        // The Join page has saved the membership it found, which the thank-you page compares with.
        await expect
          .poll(() => page.evaluate((key) => sessionStorage.getItem(key), BASELINE_KEY))
          .not.toBeNull();
        await levelCard(page, "Artist")
          .getByRole("link", { name: /^Join as Artist/ })
          .click();
        await expect(page).toHaveURL(MEMBERSHIP_FORM_URL);
        const expiresAt = inAYear();
        await recordMembership(admin, id, { level: "artist", expiresAt });

        // The page's Sanity Live connection (the stand-in's event stream) is held until the test
        // answers it with a "restart", on which <SanityLive> refreshes the page, as it does when
        // editors publish. Later connections go to the stand-in.
        let restart!: () => void;
        const restarted = new Promise<void>((resolve) => {
          restart = () => resolve();
        });
        let held = false;
        await page.route(/\/data\/live\/events\//, async (route) => {
          if (held) return route.continue();
          held = true;
          await restarted;
          await route.fulfill({
            status: 200,
            headers: {
              "content-type": "text/event-stream",
              "access-control-allow-origin": new URL(page.url()).origin,
              "access-control-allow-credentials": "true",
            },
            body: "retry: 600000\n\nevent: welcome\ndata: {}\n\nevent: restart\ndata: {}\n\n",
          });
        });
        await page.clock.install();
        const asked: string[] = [];
        page.on("request", (request) => {
          if (request.url().endsWith(STATUS_PATH)) asked.push(request.url());
        });
        await page.goto("/join/thanks");
        const status = page.getByRole("status");
        const confirmed = status.getByRole("heading", { name: "Your membership is confirmed" });
        await expect(confirmed).toBeVisible();
        await expect.poll(() => held).toBe(true);

        const refresh = page.waitForResponse((response) => {
          const request = response.request();
          return (
            new URL(request.url()).pathname === "/join/thanks" &&
            request.headers()["rsc"] === "1" &&
            !request.headers()["next-router-prefetch"]
          );
        });
        restart();
        await (await refresh).finished();
        // More than a minute passes, in steps, so most of it comes after the refreshed page has
        // rendered.
        for (let step = 0; step < 20; step++) {
          await page.clock.fastForward("00:05");
          await page.waitForTimeout(100);
        }
        await expect(confirmed).toBeVisible();
        await expect(status).toContainText(
          `Your Artist membership runs until ${longDate(expiresAt)}.`,
        );
        // The payment was recorded before the page opened, so it never had to ask.
        expect(asked).toEqual([]);
      },
    );
  });

  test("tells visitors at once that the confirmation will come by email", async ({ page }) => {
    await keepOffline(page);
    const asked: string[] = [];
    page.on("request", (request) => {
      if (request.url().endsWith(STATUS_PATH)) asked.push(request.url());
    });
    await page.goto("/join/thanks");
    await expect(page.getByRole("heading", { level: 1, name: "Thank you" })).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "We’ll email you as soon as it’s confirmed." }),
    ).toBeVisible();
    await expect(page.getByRole("status")).toHaveCount(0);
    expect(asked).toEqual([]);
  });

  test("answers only the signed-in member's own status, and visitors not at all", async ({
    page,
    request,
  }, testInfo) => {
    const visitor = await request.get(STATUS_PATH);
    expect(visitor.status()).toBe(401);
    expect(visitor.headers()["cache-control"]).toBe("private, no-store");

    const expiresAt = inAYear();
    await withMember(testInfo, "status", { level: "sponsor", expiresAt }, async ({ email }) => {
      await signIn(page, email, "/account");
      const own = await page.request.get(STATUS_PATH);
      expect(own.status()).toBe(200);
      expect(own.headers()["cache-control"]).toBe("private, no-store");
      const body = (await own.json()) as { level: string; expiresAt: string };
      expect(body.level).toBe("sponsor");
      expect(Date.parse(body.expiresAt)).toBe(Date.parse(expiresAt));
      expect(Object.keys(body).sort()).toEqual(["expiresAt", "level"]);
    });
  });
});
