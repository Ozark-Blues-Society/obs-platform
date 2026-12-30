import { randomBytes } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  expect,
  test,
  type APIRequestContext,
  type Locator,
  type Page,
  type TestInfo,
} from "@playwright/test";
import { LEVEL_DUES } from "../lib/members/levels";
import { fixtureLevelMapping, recurringMembershipPayment } from "../lib/zeffy/fixtures";
import { ZEFFY_MANAGE_PAYMENT_URL } from "../lib/zeffy/manage-payment";
import { parseMembershipPayment, type MembershipPayment } from "../lib/zeffy/membership";
import { createPaymentStore } from "../lib/zeffy/payment-store";
import { recordMembershipPayment, type RecordOptions } from "../lib/zeffy/payments";
import { BENEFITS, MEMBER_PERK_CODE, SPONSOR_PERK_CODE } from "./fixtures/sanity-site-settings.mts";
import { FIXTURE_PASSWORD } from "./support/member-files";
import { secretKey, SUPABASE_URL } from "./support/supabase-auth";
import { giveRole } from "./support/supabase-roles";

// My Account (backlog M-8), against the local Supabase stack and the e2e stand-in for Sanity, whose
// Site settings hold a perk code for every level and one for Sponsor members
// (e2e/fixtures/sanity-site-settings.mts).
//
// Each test makes the member it needs, with that membership, and deletes them afterwards. The
// seeded fixture members' dates drift as a local stack ages, and other tests sign them in. The
// addresses carry the browser project's name, so the desktop and phone runs never share a member.

const ADDRESS_PREFIX = "my-account.";
const PASSWORD = "my-account-e2e-only";
const ADMINISTRATOR = { admin: "avery.collins@example.com", password: FIXTURE_PASSWORD };
const DAY = 24 * 60 * 60 * 1000;

type Membership = {
  level: "individual" | "artist" | "sponsor";
  /** Days from now until expires_at: negative once it has lapsed. */
  expiresInDays: number;
  autoRenew: boolean;
  /**
   * The payment behind it: made online on Zeffy, or a check the membership manager recorded and
   * Zeffy has (A-1). None by default, like a member who came in with the import.
   */
  paidBy?: "zeffy" | "check";
};

type TestMember = { id: string; email: string; expiresAt: string; joinedAt: string };

function adminClient(): SupabaseClient {
  return createClient(SUPABASE_URL, secretKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Deletes the members whose address starts with `prefix`, with their profiles and payments. */
async function deleteMembers(admin: SupabaseClient, prefix: string) {
  const { data, error } = await admin.from("profiles").select("id").like("email", `${prefix}%`);
  expect(error).toBeNull();
  for (const { id } of data ?? []) {
    // First: a payment outlives its member (its profile_id is set to null).
    const { error: paymentsError } = await admin.from("payments").delete().eq("profile_id", id);
    expect(paymentsError).toBeNull();
    const { error: deleteError } = await admin.auth.admin.deleteUser(id);
    expect(deleteError).toBeNull();
  }
}

/**
 * Records the payment behind a member's membership in the ledger, as the Zeffy webhook (M-5) or the
 * check and cash screen (A-1) does: applied (period_end set), with what Zeffy says about it.
 */
async function recordPayment(
  admin: SupabaseClient,
  member: { id: string; email: string; expiresAt: string },
  membership: Membership,
) {
  const zeffyId = `e2e-my-account-${randomBytes(6).toString("hex")}`;
  const paidAt = new Date(Date.parse(member.expiresAt) - 365 * DAY);
  const dues = LEVEL_DUES.find((each) => each.level === membership.level)!;
  const rate = fixtureLevelMapping.find((each) => each.level === membership.level)!;
  const online = membership.paidBy === "zeffy";
  // The fields of Zeffy's payment that the ledger keeps: a card payment on the membership form,
  // renewing each year or not, or the check, entered in Zeffy by hand.
  const details: MembershipPayment = {
    id: zeffyId,
    created: Math.floor(paidAt.getTime() / 1000),
    amount: dues.pricePerYear * 100,
    currency: "usd",
    status: "succeeded",
    type: online ? "online" : "manual",
    refund_status: "none",
    dispute: null,
    buyer: { email: member.email, first_name: "Sam", last_name: "Rivers" },
    campaign_id: rate.campaignId,
    campaign_category: "membership",
    items: [{ type: "ticket", rate_id: rate.rateId, rate_title: dues.title }],
    receipt_url: null,
    recurring:
      online && membership.autoRenew
        ? {
            is_recurring: true,
            status: "active",
            current_period_end: Math.floor(Date.parse(member.expiresAt) / 1000),
          }
        : null,
  };
  const { error } = await admin.from("payments").insert({
    profile_id: member.id,
    kind: membership.paidBy,
    amount_cents: details.amount,
    paid_at: paidAt.toISOString(),
    level: membership.level,
    period_end: member.expiresAt,
    zeffy_payment_id: zeffyId,
    zeffy_details: details,
  });
  expect(error).toBeNull();
}

/**
 * Runs `body` with a new member who has this membership, as the payment webhook (M-5) records it, and
 * deletes them afterwards, with any an earlier run of the same test left behind.
 */
async function withMember(
  testInfo: TestInfo,
  name: string,
  membership: Membership,
  body: (member: TestMember) => Promise<void>,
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
      user_metadata: { first_name: "Sam", last_name: "Rivers" },
    });
    expect(error).toBeNull();
    const id = data.user!.id;
    const expiresAt = new Date(Date.now() + membership.expiresInDays * DAY).toISOString();
    const joinedAt = new Date(Date.parse(expiresAt) - 3 * 365 * DAY).toISOString();
    // The sign-up trigger has made the profile.
    const { error: updateError } = await admin
      .from("profiles")
      .update({
        level: membership.level,
        expires_at: expiresAt,
        auto_renew: membership.autoRenew,
        joined_at: joinedAt,
        phone: "(479) 555-0177",
      })
      .eq("id", id);
    expect(updateError).toBeNull();
    if (membership.paidBy) await recordPayment(admin, { id, email, expiresAt }, membership);
    await body({ id, email, expiresAt, joinedAt });
  } finally {
    await deleteMembers(admin, prefix);
  }
}

async function signIn(page: Page, email: string) {
  await page.goto("/sign-in?next=%2Faccount");
  const form = page.getByRole("region", { name: "Sign in with a password" });
  await form.getByLabel("Email address").fill(email);
  await form.getByLabel("Password").fill(PASSWORD);
  await form.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/account$/);
  await expect(page.getByRole("heading", { level: 1, name: "My Account" })).toBeVisible();
}

/** "March 14, 2027": the day a timestamp falls on in the Society's time zone. */
const longDate = (timestamp: string) =>
  new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "America/Chicago" }).format(
    new Date(timestamp),
  );
const year = (timestamp: string) =>
  new Intl.DateTimeFormat("en-US", { year: "numeric", timeZone: "America/Chicago" }).format(
    new Date(timestamp),
  );

/** Each term in a card's definition list with its definition, as the page reads them. */
async function facts(card: Locator): Promise<[string, string][]> {
  await expect(card).toBeVisible();
  return card.evaluate((element) =>
    [...element.querySelectorAll("dt")].map((term): [string, string] => [
      term.textContent ?? "",
      term.nextElementSibling?.textContent ?? "",
    ]),
  );
}

const benefitsOf = (level: Membership["level"]) =>
  BENEFITS.filter((benefit) => benefit.levels.includes(level)).map((benefit) => benefit.text);

/**
 * Everything the server sends for a page: its HTML, and the RSC payload a client-side navigation
 * fetches. `request` carries the cookies of whoever is asking.
 */
async function everythingSent(request: APIRequestContext, path: string): Promise<string> {
  const html = await request.get(path);
  const rsc = await request.get(path, { headers: { RSC: "1" } });
  expect(html.status()).toBe(200);
  expect(rsc.status()).toBe(200);
  return `${await html.text()}\n${await rsc.text()}`;
}

async function expectNoSidewaysScrolling(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, "no sideways scrolling").toBeLessThanOrEqual(0);
}

/** The membership card's link to manage the payment and auto-renew on Zeffy (M-6). */
const MANAGE_PAYMENT = "Manage payment or auto-renew on Zeffy";
const SIGN_IN_HINT =
  "On Zeffy, the service that takes our payments, sign in with the email address you paid with.";
const AUTO_RENEW_NOTE =
  "To have your membership renew by itself each year, renew online and leave auto-renew on.";

/**
 * Refuses every request the browser would send off this machine, and answers the manage-payment
 * address with a stand-in page. Returns the requests that were on their way to Zeffy.
 */
async function keepOffline(page: Page): Promise<string[]> {
  const toZeffy: string[] = [];
  await page.route(
    (url) => url.hostname !== "localhost" && url.hostname !== "127.0.0.1",
    async (route) => {
      const url = route.request().url();
      if (/(^|\.)zeffy\.com$/.test(new URL(url).hostname)) toZeffy.push(url);
      if (url === ZEFFY_MANAGE_PAYMENT_URL) {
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

test("an active Sponsor member who paid by check sees their membership and both perk codes", async ({
  page,
}, testInfo) => {
  const membership = {
    level: "sponsor",
    expiresInDays: 200,
    autoRenew: false,
    paidBy: "check",
  } as const;
  await withMember(testInfo, "sponsor", membership, async (member) => {
    await signIn(page, member.email);

    const card = page.getByRole("region", { name: "Sponsor member" });
    expect(await facts(card)).toEqual([
      ["Level", "Sponsor"],
      ["Status", "Active"],
      ["Renewal date", longDate(member.expiresAt)],
      ["Auto-renew", "Off"],
      ["Member since", year(member.joinedAt)],
    ]);
    // Nothing to manage on Zeffy for a check, even one Zeffy has: only how to get auto-renew.
    await expect(card.getByRole("link")).toHaveCount(0);
    await expect(card).toContainText(AUTO_RENEW_NOTE);

    const perks = page.getByRole("region", { name: "Member perks" });
    expect(await facts(perks)).toEqual([
      ["Member discount code", MEMBER_PERK_CODE],
      ["Sponsor discount code", SPONSOR_PERK_CODE],
    ]);
    await expect(perks.getByRole("listitem")).toHaveText(benefitsOf("sponsor"));
    await expectNoSidewaysScrolling(page);

    // Staff write the perks' labels, details and benefits in Site settings, so one may hold a long
    // web address with nowhere to break a line: it wraps inside the card instead of widening the
    // page (op-hxs).
    await perks.evaluate((element, address) => {
      for (const text of element.querySelectorAll("dt, dd.text-small, li")) {
        text.textContent = address;
      }
    }, "https://example.com/merchtablediscountforeverymemberoneveryorderthisseason");
    await expectNoSidewaysScrolling(page);
  });
});

test("an Individual member on auto-renew gets the member code but never the Sponsor code", async ({
  page,
}, testInfo) => {
  // Within 30 days of the renewal date, but it renews by itself: nothing for the member to do but
  // manage it on Zeffy if they want to.
  const membership = {
    level: "individual",
    expiresInDays: 12,
    autoRenew: true,
    paidBy: "zeffy",
  } as const;
  await withMember(testInfo, "auto-renew", membership, async (member) => {
    await signIn(page, member.email);

    const card = page.getByRole("region", { name: "Individual member" });
    expect(await facts(card)).toEqual([
      ["Level", "Individual"],
      ["Status", "Active"],
      ["Renewal date", longDate(member.expiresAt)],
      ["Auto-renew", "On"],
      ["Member since", year(member.joinedAt)],
    ]);
    await expect(card.getByRole("link")).toHaveCount(1);
    await expect(card.getByRole("link", { name: MANAGE_PAYMENT })).toHaveAttribute(
      "href",
      ZEFFY_MANAGE_PAYMENT_URL,
    );
    await expect(card).not.toContainText(AUTO_RENEW_NOTE);

    const perks = page.getByRole("region", { name: "Member perks" });
    expect(await facts(perks)).toEqual([["Member discount code", MEMBER_PERK_CODE]]);
    await expect(perks.getByRole("listitem")).toHaveText(benefitsOf("individual"));
    const sent = await everythingSent(page.request, "/account");
    expect(sent).toContain(MEMBER_PERK_CODE);
    expect(sent).not.toContain(SPONSOR_PERK_CODE);
  });
});

test("a member who paid on Zeffy manages their payment there: the link opens Zeffy's sign-in page in the same tab", async ({
  page,
}, testInfo) => {
  // Paid once, without auto-renew: Zeffy still has the payment and its receipt.
  const membership = {
    level: "artist",
    expiresInDays: 150,
    autoRenew: false,
    paidBy: "zeffy",
  } as const;
  await withMember(testInfo, "paid-on-zeffy", membership, async (member) => {
    const toZeffy = await keepOffline(page);
    await signIn(page, member.email);

    const card = page.getByRole("region", { name: "Artist member" });
    expect(await facts(card)).toContainEqual(["Auto-renew", "Off"]);
    const manage = card.getByRole("link", { name: MANAGE_PAYMENT });
    await expect(manage).toHaveAttribute("href", ZEFFY_MANAGE_PAYMENT_URL);
    await expect(card.getByRole("link")).toHaveCount(1);
    await expect(card).toContainText(SIGN_IN_HINT);
    await expect(card).not.toContainText(AUTO_RENEW_NOTE);
    await expectNoSidewaysScrolling(page);
    expect(toZeffy).toEqual([]);

    await manage.click();
    await expect(page.getByRole("heading", { name: "Zeffy stand-in" })).toBeVisible();
    expect(page.url()).toBe("https://www.zeffy.com/login");
    expect(toZeffy).toEqual([ZEFFY_MANAGE_PAYMENT_URL]);
    // Back returns to My Account.
    await page.goBack();
    await expect(page).toHaveURL(/\/account$/);
    await expect(page.getByRole("region", { name: "Artist member" })).toBeVisible();
  });
});

test("a member whose membership ends soon is asked to renew", async ({ page }, testInfo) => {
  const membership = { level: "artist", expiresInDays: 12, autoRenew: false } as const;
  await withMember(testInfo, "ends-soon", membership, async (member) => {
    await signIn(page, member.email);

    const card = page.getByRole("region", { name: "Artist member" });
    expect(await facts(card)).toContainEqual(["Status", "Expiring soon"]);
    await expect(card).toContainText(
      `Renew by ${longDate(member.expiresAt)} to keep your member perks.`,
    );
    await expect(card.getByRole("link", { name: "Renew now" })).toHaveAttribute("href", "/join");
  });
});

test("a lapsed member sees when it ended and how to renew, and gets no perk codes", async ({
  page,
}, testInfo) => {
  const membership = { level: "sponsor", expiresInDays: -20, autoRenew: false } as const;
  await withMember(testInfo, "lapsed", membership, async (member) => {
    await signIn(page, member.email);

    const card = page.getByRole("region", { name: "Your membership has ended" });
    expect(await facts(card)).toEqual([
      ["Level", "Sponsor"],
      ["Status", "Ended"],
      ["Ended on", longDate(member.expiresAt)],
    ]);
    await expect(card.getByRole("link")).toHaveText(["Renew your membership"]);
    await expect(card.getByRole("link", { name: "Renew your membership" })).toHaveAttribute(
      "href",
      "/join",
    );
    await expect(page.getByRole("region", { name: "Member perks" })).toContainText(
      "Your perk codes and member benefits come back when you renew.",
    );

    const sent = await everythingSent(page.request, "/account");
    expect(sent).toContain("Your membership has ended");
    expect(sent).not.toContain(MEMBER_PERK_CODE);
    expect(sent).not.toContain(SPONSOR_PERK_CODE);
    await expectNoSidewaysScrolling(page);
  });
});

test("a member whose auto-renewal hasn't been paid is sent to Zeffy first, to update their card", async ({
  page,
}, testInfo) => {
  const membership = {
    level: "artist",
    expiresInDays: -3,
    autoRenew: true,
    paidBy: "zeffy",
  } as const;
  await withMember(testInfo, "renewal-not-paid", membership, async (member) => {
    const toZeffy = await keepOffline(page);
    await signIn(page, member.email);

    const card = page.getByRole("region", { name: "Your membership has ended" });
    expect(await facts(card)).toEqual([
      ["Level", "Artist"],
      ["Status", "Ended"],
      ["Ended on", longDate(member.expiresAt)],
    ]);
    await expect(card).toContainText(
      "Your membership was set to renew by itself, but the renewal payment hasn’t come through.",
    );
    // In this order: a membership bought here while Zeffy still tries the payment is a second one.
    await expect(card.getByRole("link")).toHaveText([MANAGE_PAYMENT, "Renew your membership"]);
    await expect(card.getByRole("link", { name: MANAGE_PAYMENT })).toHaveAttribute(
      "href",
      ZEFFY_MANAGE_PAYMENT_URL,
    );
    await expect(card).toContainText(
      "If Zeffy has already cancelled the renewal, renew here instead.",
    );
    await expect(card.getByRole("link", { name: "Renew your membership" })).toHaveAttribute(
      "href",
      "/join",
    );
    await expectNoSidewaysScrolling(page);
    expect(toZeffy).toEqual([]);
  });
});

// Payments on the payment review list (M-5), which change no membership until staff process them:
// My Account and the Join page say that one waits, instead of asking for another (op-0vy.75).
const IN_REVIEW =
  "We have your membership payment and are checking it, so you don’t need to pay again.";

/**
 * Zeffy takes an Individual renewal from the member, and the webhook's own rules leave it on the
 * review list, naming them: its rate isn't in the level mapping (`unmapped_rate`), or it's under the
 * address they signed in with until now (`unmatched`).
 */
async function payForReview(member: TestMember, reason: "unmapped_rate" | "unmatched") {
  const admin = adminClient();
  let signInWith = member.email;
  if (reason === "unmatched") {
    signInWith = member.email.replace("@", ".new@");
    const { error } = await admin.auth.admin.updateUserById(member.id, { email: signInWith });
    expect(error).toBeNull();
  }
  const [item] = recurringMembershipPayment.items;
  const parsed = parseMembershipPayment({
    ...recurringMembershipPayment,
    id: `e2e-my-account-${randomBytes(6).toString("hex")}`,
    created: Math.floor(Date.now() / 1000),
    buyer: { ...recurringMembershipPayment.buyer, email: member.email },
    items: [reason === "unmapped_rate" ? { ...item, rate_id: "e2e-my-account-rate" } : item],
    recurring: null,
  });
  if (!parsed.ok) throw new Error(`The test payment can't be read: ${parsed.problem}`);
  const { payment } = parsed;
  const deps = {
    store: createPaymentStore(admin),
    sendWelcome: () => Promise.reject(new Error("A member who renews gets no welcome email")),
  };
  const record = (options?: RecordOptions) => recordMembershipPayment(payment, deps, options);
  expect(await record()).toEqual({ outcome: "flagged", reason, profileId: member.id });
  return {
    signInWith,
    /** As the review list's "Apply to this member" does. */
    apply: async () =>
      expect(await record({ formerAddressOf: member.id })).toMatchObject({ outcome: "applied" }),
    /** As its "Dismiss" does. */
    dismiss: async () => {
      const { error } = await admin
        .from("payments")
        .update({ reviewed_at: new Date().toISOString(), review_outcome: "dismissed" })
        .eq("zeffy_payment_id", payment.id);
      expect(error).toBeNull();
    },
  };
}

/** Opens the Join page and returns every paragraph of its box for whoever is signed in. */
async function joinNote(page: Page): Promise<string[]> {
  await page.goto("/join");
  const note = page.getByRole("region", { name: "You’re signed in" });
  await expect(note).toBeVisible();
  await expectNoSidewaysScrolling(page);
  return note.getByRole("paragraph").allInnerTexts();
}

for (const { name, autoRenew, reason, links } of [
  { name: "on auto-renew", autoRenew: true, reason: "unmatched", links: [MANAGE_PAYMENT] },
  { name: "not on auto-renew", autoRenew: false, reason: "unmapped_rate", links: [] },
] as const) {
  test(`a lapsed member ${name} isn't asked to pay again while staff check their payment`, async ({
    page,
  }, testInfo) => {
    const membership = {
      level: "individual",
      expiresInDays: -3,
      autoRenew,
      paidBy: autoRenew ? "zeffy" : "check",
    } as const;
    await withMember(testInfo, `in-review-${reason}`, membership, async (member) => {
      const toZeffy = await keepOffline(page);
      const ended = `Your Individual membership ended on ${longDate(member.expiresAt)}.`;
      const payment = await payForReview(member, reason);
      await signIn(page, payment.signInWith);

      const card = page.getByRole("region", { name: "Your membership has ended" });
      await expect(card).toContainText(
        `${IN_REVIEW} Your new renewal date will show here once that’s done.`,
      );
      await expect(card.getByRole("link")).toHaveText([...links]);
      await expect(card).not.toContainText(/hasn’t come through|renew here|Renew to/);
      await expect(page.getByRole("region", { name: "Member perks" })).toContainText(
        "Your perk codes and member benefits will appear here once we’ve checked your payment.",
      );
      await expectNoSidewaysScrolling(page);
      expect(await joinNote(page)).toEqual([
        `${ended} ${IN_REVIEW} Your new renewal date will show on My Account once that’s done.`,
      ]);

      // Once staff have dealt with it, both pages are as they are for anyone else.
      if (reason === "unmatched") {
        await payment.apply();
        expect((await joinNote(page))[1]).toMatch(/^Your Individual membership runs until /);
        await page.goto("/account");
        const active = page.getByRole("region", { name: "Individual member" });
        expect(await facts(active)).toContainEqual(["Status", "Active"]);
        await expect(active).not.toContainText(IN_REVIEW);
      } else {
        await payment.dismiss();
        expect((await joinNote(page))[1]).toBe(`${ended} Choose a level below to renew it.`);
        await page.goto("/account");
        await expect(card.getByRole("link")).toHaveText(["Renew your membership"]);
        await expect(card).not.toContainText(IN_REVIEW);
      }
      expect(toZeffy).toEqual([]);
    });
  });
}

test("staff who may read everyone's payments see only their own on My Account and the Join page", async ({
  page,
  request,
}, testInfo) => {
  const membership = { level: "individual", expiresInDays: -3, autoRenew: false } as const;
  await withMember(testInfo, "in-review-other", membership, async (other) => {
    await payForReview(other, "unmapped_rate");
    await withMember(testInfo, "in-review-manager", membership, async (manager) => {
      await giveRole(request, ADMINISTRATOR, manager.email, "membership_manager");
      await signIn(page, manager.email);

      const card = page.getByRole("region", { name: "Your membership has ended" });
      await expect(card.getByRole("link")).toHaveText(["Renew your membership"]);
      await expect(card).not.toContainText(IN_REVIEW);
      expect((await joinNote(page))[1]).toBe(
        `Your Individual membership ended on ${longDate(manager.expiresAt)}. Choose a level below to renew it.`,
      );
    });
  });
});

test("no page sends a perk code to a visitor", async ({ request }) => {
  // Every page loads Site settings for its footer (sanity/site-chrome.ts), without the codes.
  for (const path of ["/", "/sign-in"]) {
    const sent = await everythingSent(request, path);
    expect(sent, path).not.toContain(MEMBER_PERK_CODE);
    expect(sent, path).not.toContain(SPONSOR_PERK_CODE);
  }
});

test("a member changes their name and phone, but nothing else", async ({ page }, testInfo) => {
  const membership = { level: "individual", expiresInDays: 100, autoRenew: false } as const;
  await withMember(testInfo, "details", membership, async (member) => {
    await signIn(page, member.email);
    const details = page.getByRole("region", { name: "Your details" });
    const firstName = details.getByLabel("First name");
    const lastName = details.getByLabel("Last name (optional)");
    const phone = details.getByLabel("Phone (optional)");
    const save = details.getByRole("button", { name: "Save details" });
    await expect(firstName).toHaveValue("Sam");
    await expect(lastName).toHaveValue("Rivers");
    await expect(phone).toHaveValue("(479) 555-0177");

    // Each problem is announced and tied to the field it's about, and what was typed stays.
    await firstName.fill("");
    await save.click();
    await expect(details.getByRole("alert")).toHaveText("Enter your first name.");
    await expect(firstName).toHaveAttribute("aria-invalid", "true");
    await firstName.fill("Samantha");
    await phone.fill("call me");
    await save.click();
    await expect(details.getByRole("alert")).toHaveText(
      "Enter a phone number with its area code, such as (479) 555-0123, or leave it blank.",
    );
    await expect(phone).toHaveAttribute("aria-invalid", "true");
    await expect(firstName).toHaveValue("Samantha");

    await lastName.fill("  Rivers-Hale ");
    await phone.fill("479-555-0188");
    await save.click();
    await expect(details.getByRole("status")).toHaveText("Your details are saved.");
    await expect(lastName).toHaveValue("Rivers-Hale");

    await page.reload();
    await expect(firstName).toHaveValue("Samantha");
    await expect(lastName).toHaveValue("Rivers-Hale");
    await expect(phone).toHaveValue("479-555-0188");

    const { data, error } = await adminClient()
      .from("profiles")
      .select("first_name, last_name, phone, level, expires_at")
      .eq("id", member.id)
      .single();
    expect(error).toBeNull();
    expect(data).toMatchObject({
      first_name: "Samantha",
      last_name: "Rivers-Hale",
      phone: "479-555-0188",
      level: "individual",
    });
    expect(Date.parse(data!.expires_at)).toBe(Date.parse(member.expiresAt));
  });
});
