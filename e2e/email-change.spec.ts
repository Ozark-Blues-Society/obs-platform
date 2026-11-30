import { randomBytes } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { EMAIL_CHANGE_MESSAGES } from "../lib/auth/email-change-state";
import { MESSAGES } from "../lib/auth/sign-in-state";
import { standInSubscriber } from "./support/mailerlite";
import {
  clearInbox,
  EMAIL_CHANGE_SUBJECT,
  EMAIL_CHANGED_SUBJECT,
  emailChangeLinkFor,
  emailHtml,
  emailsTo,
} from "./support/mailpit";
import { secretKey, SUPABASE_URL } from "./support/supabase-auth";

// Changing the sign-in address from My Account (op-0vy.31), against the local Supabase stack, its
// Mailpit and the MailerLite stand-in (e2e/support/mailerlite-stand-in.mts). Supabase Auth emails a
// link to the current address and one to the new address (double_confirm_changes in
// supabase/config.jsonc), and changes the address once both are used.
//
// The test makes the member it needs and deletes them afterwards. Both of their addresses start
// with the test's prefix, so the clean-up finds them whichever one they end up with. The addresses
// carry the browser project's name, so the desktop and phone (390px) runs never share a member.

const ADDRESS_PREFIX = "email-change.";
const PASSWORD = "email-change-e2e-only";
const YEAR = 365 * 24 * 60 * 60 * 1000;
/** A seeded fixture member (supabase/seed.sql): an address another account has. */
const SOMEONE_ELSE = "casey.brooks@example.com";

type TestMember = { id: string; email: string; newEmail: string };

function adminClient(): SupabaseClient {
  return createClient(SUPABASE_URL, secretKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Deletes the members whose address starts with `prefix`, and what the MailerLite sync recorded. */
async function deleteMembers(admin: SupabaseClient, prefix: string) {
  const { data, error } = await admin.from("profiles").select("id").like("email", `${prefix}%`);
  expect(error).toBeNull();
  for (const { id } of data ?? []) {
    // Their record of address changes goes with the account.
    const { error: deleteError } = await admin.auth.admin.deleteUser(id);
    expect(deleteError).toBeNull();
  }
  // A MailerLite record outlives its profile (it isn't a foreign key), so delete those by address.
  const { error: recordsError } = await admin
    .from("mailerlite_subscribers")
    .delete()
    .like("email", `${prefix}%`);
  expect(recordsError).toBeNull();
}

/** Runs `body` with a new Individual member and an address to move to, and deletes them afterwards. */
async function withMember(
  testInfo: TestInfo,
  name: string,
  body: (member: TestMember) => Promise<void>,
) {
  const admin = adminClient();
  const prefix = `${ADDRESS_PREFIX}${testInfo.project.name}.${name}.`;
  await deleteMembers(admin, prefix);
  try {
    const tag = randomBytes(4).toString("hex");
    const email = `${prefix}${tag}@example.com`;
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password: PASSWORD,
      email_confirm: true,
      user_metadata: { first_name: "Sam", last_name: "Rivers" },
    });
    expect(error).toBeNull();
    const id = data.user!.id;
    const { error: updateError } = await admin
      .from("profiles")
      .update({
        level: "individual",
        status: "active",
        expires_at: new Date(Date.now() + YEAR).toISOString(),
      })
      .eq("id", id);
    expect(updateError).toBeNull();
    await body({ id, email, newEmail: `${prefix}new-${tag}@example.org` });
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
}

async function expectNoSidewaysScrolling(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, "no sideways scrolling").toBeLessThanOrEqual(0);
}

test("a member changes their sign-in address with a link to each address, then signs in with it", async ({
  page,
  browser,
  request,
}, testInfo) => {
  test.slow();
  await withMember(testInfo, "both-links", async ({ id, email, newEmail }) => {
    const admin = adminClient();
    const profileEmail = async () => {
      const { data, error } = await admin.from("profiles").select("email").eq("id", id).single();
      expect(error).toBeNull();
      return data!.email as string;
    };

    await signIn(page, email);
    await expect(page).toHaveURL(/\/account$/);

    // MailerLite has the member under their address once something syncs them: a new name, here.
    const details = page.getByRole("region", { name: "Your details" });
    await details.getByLabel("First name").fill("Samantha");
    await details.getByRole("button", { name: "Save details" }).click();
    await expect(details.getByRole("status")).toHaveText("Your details are saved.");
    await expect.poll(() => standInSubscriber(request, email)).not.toBeNull();
    const subscriber = await standInSubscriber(request, email);
    expect(subscriber?.groups).toContain("Website: Active members");

    await details.getByRole("link", { name: "Change your sign-in email address" }).click();
    await expect(page).toHaveURL(/\/account\/email$/);
    const main = page.getByRole("main");
    await expect(
      page.getByRole("heading", { level: 1, name: "Change your sign-in email address" }),
    ).toBeVisible();
    await expect(main).toContainText(`You sign in with ${email}.`);
    await expectNoSidewaysScrolling(page);
    const field = main.getByLabel("New email address");
    const send = main.getByRole("button", { name: "Send the confirmation links" });

    // Another account's address and their own are refused on the field, and nobody is emailed.
    await clearInbox(request, email);
    await field.fill(SOMEONE_ELSE);
    await send.click();
    await expect(main.getByRole("alert")).toHaveText(EMAIL_CHANGE_MESSAGES.taken);
    await expect(field).toHaveAttribute("aria-invalid", "true");
    await field.fill(email.toUpperCase());
    await send.click();
    await expect(main.getByRole("alert")).toHaveText(EMAIL_CHANGE_MESSAGES.same);
    expect(await emailsTo(request, email)).toEqual([]);

    await clearInbox(request, newEmail);
    await field.fill(newEmail);
    await send.click();
    await expect(main.getByRole("status")).toContainText(
      `We’ve emailed a confirmation link to ${email} and another to ${newEmail}.`,
    );
    await expectNoSidewaysScrolling(page);

    // One email to each address, each with a link of its own to /auth/confirm.
    const oldLink = await emailChangeLinkFor(request, email);
    const newLink = await emailChangeLinkFor(request, newEmail);
    for (const link of [oldLink, newLink]) {
      expect(link.pathname).toBe("/auth/confirm");
      expect(link.searchParams.get("type")).toBe("email_change");
      expect(link.searchParams.get("token_hash")).toBeTruthy();
    }
    expect(oldLink.searchParams.get("token_hash")).not.toBe(newLink.searchParams.get("token_hash"));

    // Opening a link uses nothing up: only the button does.
    await page.goto(oldLink.pathname + oldLink.search);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Confirm your new sign-in address",
    );
    await page.reload();
    await page.getByRole("button", { name: "Confirm the change" }).click();
    await expect(main.getByRole("status")).toContainText("That’s one of the two links.");
    await expect(page.getByRole("button", { name: "Link used" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    // Nothing changes until both are used.
    expect(await profileEmail()).toBe(email);

    // The other link, on a device that isn't signed in: it finishes the change and signs it in.
    const otherDevice = await browser.newContext();
    try {
      const other = await otherDevice.newPage();
      await other.goto(newLink.pathname + newLink.search);
      await other.getByRole("button", { name: "Confirm the change" }).click();
      await expect(other.getByRole("main").getByRole("status")).toContainText(
        `From now on, sign in with ${newEmail}.`,
      );
      await expectNoSidewaysScrolling(other);
      await other.getByRole("link", { name: "Go to My Account" }).click();
      await expect(other.getByRole("main")).toContainText(`You’re signed in as ${newEmail}.`);
    } finally {
      await otherDevice.close();
    }

    // The profile follows, the change is on record, and MailerLite moves the subscriber.
    expect(await profileEmail()).toBe(newEmail);
    const { data: record, error } = await admin
      .from("email_address_changes")
      .select("old_email, new_email")
      .eq("profile_id", id);
    expect(error).toBeNull();
    expect(record).toEqual([{ old_email: email, new_email: newEmail }]);
    await expect.poll(() => standInSubscriber(request, newEmail)).toEqual(subscriber);
    expect(await standInSubscriber(request, email)).toBeNull();

    // The old address hears that the change is done; the new one only ever got its link.
    const subjects = async (address: string) =>
      (await emailsTo(request, address)).map(({ Subject }) => Subject);
    await expect.poll(() => subjects(email)).toContain(EMAIL_CHANGED_SUBJECT);
    expect((await subjects(email)).sort()).toEqual([EMAIL_CHANGE_SUBJECT, EMAIL_CHANGED_SUBJECT]);
    expect(await subjects(newEmail)).toEqual([EMAIL_CHANGE_SUBJECT]);
    const notice = (await emailsTo(request, email)).find(
      ({ Subject }) => Subject === EMAIL_CHANGED_SUBJECT,
    )!;
    const html = await emailHtml(request, notice.ID);
    expect(html).toContain(email);
    expect(html).toContain(newEmail);
    expect(html).not.toContain("/auth/confirm");

    // A link that's been used says so.
    await page.goto(oldLink.pathname + oldLink.search);
    await page.getByRole("button", { name: "Confirm the change" }).click();
    await expect(main.getByRole("status")).toContainText(
      "That link has expired or was already used.",
    );

    // Signing in: the new address works, the old one doesn't any more.
    const freshDevice = await browser.newContext();
    try {
      const fresh = await freshDevice.newPage();
      await signIn(fresh, email);
      await expect(
        fresh.getByRole("region", { name: "Sign in with a password" }).getByRole("alert"),
      ).toContainText(MESSAGES.wrongPassword);
      await signIn(fresh, newEmail);
      await expect(fresh).toHaveURL(/\/account$/);
      await expect(fresh.getByRole("main")).toContainText(`You’re signed in as ${newEmail}.`);
    } finally {
      await freshDevice.close();
    }
  });
});
