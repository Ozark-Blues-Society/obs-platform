import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { recurringMembershipPayment } from "../../lib/zeffy/fixtures";
import { parseMembershipPayment } from "../../lib/zeffy/membership";
import { FIXTURE_PASSWORD } from "../support/member-files";
import { deleteFromStandIn, SANITY_STAND_IN_URL } from "../support/sanity";
import { SUPABASE_URL, clientAs, secretKey } from "../support/supabase-auth";
import { savePng } from "./save";

// Screenshots of the admin screens for the volunteer guide (docs/volunteer-guide/), from the local
// stack's synthetic fixtures (scripts/fixtures/) and the e2e stand-ins: `pnpm guide:screenshots`.
// Each screen is shot as the fixture staff member who'd use it. What a screen needs beyond the
// fixtures (a member with payments, a payment to review, a file, digest posts) is made here, with
// names no fixture or test uses, and deleted at the end, so the fixture members stay as they are.
const ADMIN = "avery.collins@example.com";
const MANAGER = "jordan.ellis@example.com"; // Membership Manager, the role the treasurer gets
const MODERATOR = "dale.ramsey@example.com";
const EDITOR = "morgan.hale@example.com";

// A member of the screenshots' own (Artist, ends in 12 days), and the buyer of a payment for a rate
// the level mapping doesn't have yet.
const MEMBER = { email: "lou.hartley@example.com", first: "Lou", last: "Hartley" };
const BUYER = { email: "sam.ortega@example.com", first: "Sam", last: "Ortega" };
const FILE_TITLE = "November board minutes";
const FILE_BUCKET = "member-files";

const DAY = 24 * 60 * 60 * 1000;
const NO_SESSION = { auth: { persistSession: false, autoRefreshToken: false } };
const service = (): SupabaseClient => createClient(SUPABASE_URL, secretKey(), NO_SESSION);

/**
 * Saves a screenshot of `locator`, with `margin` pixels of the page around it, as
 * docs/volunteer-guide/images/<name>.png, once the screen has no "Loading…" placeholder left.
 * `maxHeight` cuts a long one off at the bottom. The Next.js dev tools button stays out of it.
 */
async function shoot(
  page: Page,
  locator: Locator,
  name: string,
  { margin = 16, maxHeight = Infinity }: { margin?: number; maxHeight?: number } = {},
) {
  await expect(page.getByRole("main").getByText(/^Loading .*…$/)).toHaveCount(0);
  await page.evaluate(() => window.scrollTo(0, 0));
  const box = await locator.boundingBox();
  if (!box) throw new Error(`Nothing to take the ${name} screenshot of`);
  const png = await page.screenshot({
    fullPage: true,
    clip: {
      x: Math.max(0, box.x - margin),
      y: Math.max(0, box.y - margin),
      width: box.width + 2 * margin,
      height: Math.min(box.height + 2 * margin, maxHeight),
    },
    animations: "disabled",
    caret: "hide",
    style: "nextjs-portal { display: none !important; }",
  });
  await savePng(png, name);
}

// Only the local servers: nothing on a screenshot may come from the internet.
test.beforeEach(async ({ context }) => {
  await context.route(
    (url) => !["localhost", "127.0.0.1"].includes(url.hostname),
    (route) => route.abort(),
  );
});

async function signIn(page: Page, email: string, next: string) {
  await page.goto(`/sign-in?next=${encodeURIComponent(next)}`);
  const form = page.getByRole("region", { name: "Sign in with a password" });
  await form.getByLabel("Email address").fill(email);
  await form.getByLabel("Password").fill(FIXTURE_PASSWORD);
  await form.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL((url) => url.pathname + url.search === next);
}

/** Deletes what the screenshots made, including anything a run that stopped half-way left. */
async function deleteMade() {
  const db = service();
  const { data: people } = await db
    .from("profiles")
    .select("id")
    .in("email", [MEMBER.email, BUYER.email]);
  for (const { id } of people ?? []) {
    await db.from("payments").delete().eq("profile_id", id);
    await db.auth.admin.deleteUser(id);
  }
  await db.from("payments").delete().eq("zeffy_details->buyer->>email", BUYER.email);
  // Recording the check syncs the member to the MailerLite stand-in. That record outlives its
  // profile (it isn't a foreign key), so delete it by address, as the e2e tests do.
  await db.from("mailerlite_subscribers").delete().in("email", [MEMBER.email, BUYER.email]);
  // Files are the editor's to delete: the site's server code can't reach their table.
  const editor = await clientAs(EDITOR, FIXTURE_PASSWORD);
  const { data: files, error } = await editor
    .from("member_files")
    .select("id, object_path")
    .eq("title", FILE_TITLE);
  expect(error, error?.message).toBeNull();
  for (const file of files ?? []) {
    await editor.storage.from(FILE_BUCKET).remove([file.object_path]);
    await editor.from("member_files").delete().eq("id", file.id);
  }
}

test.beforeAll(deleteMade);
test.afterAll(deleteMade);

test("the member list and recording a check payment", async ({ page }) => {
  const db = service();
  const { data, error } = await db.auth.admin.createUser({
    email: MEMBER.email,
    email_confirm: true,
    user_metadata: { first_name: MEMBER.first, last_name: MEMBER.last },
  });
  expect(error, error?.message).toBeNull();
  const id = data.user!.id;
  const expiresAt = new Date(Date.now() + 12 * DAY);
  // The sign-up trigger makes the profile.
  const { error: profileError } = await db
    .from("profiles")
    .update({
      level: "artist",
      status: "expiring",
      expires_at: expiresAt.toISOString(),
      joined_at: new Date(expiresAt.getTime() - 3 * 365 * DAY).toISOString(),
      phone: "479-555-0142",
    })
    .eq("id", id);
  expect(profileError, profileError?.message).toBeNull();
  // Last year's payment, made online on Zeffy.
  const { error: paymentError } = await db.from("payments").insert({
    profile_id: id,
    kind: "zeffy",
    amount_cents: 5000,
    paid_at: new Date(expiresAt.getTime() - 365 * DAY).toISOString(),
    level: "artist",
    period_end: expiresAt.toISOString(),
    zeffy_payment_id: randomUUID(),
  });
  expect(paymentError, paymentError?.message).toBeNull();

  await signIn(page, MANAGER, "/admin/members");
  const main = page.getByRole("main");
  await expect(main.getByRole("link", { name: "Lou Hartley" })).toBeVisible();
  await shoot(page, main, "members-list", { margin: 0, maxHeight: 1300 });

  await page.goto(`/admin/members/${id}`);
  const record = page.getByRole("region", { name: "Record a check or cash payment" });
  await record.getByLabel("Check").check();
  await shoot(page, main, "member-page", { margin: 0 });

  await record.getByRole("button", { name: "Record payment" }).click();
  await expect(record.getByRole("status")).toContainText("until");
  await shoot(page, page.getByRole("region", { name: "Payments", exact: true }), "member-payments");

  await page.goto("/admin/members");
  await shoot(
    page,
    page.getByRole("region", { name: /^Not in Zeffy yet/ }),
    "members-not-in-zeffy",
  );
});

test("a payment to review and the level mapping", async ({ page }) => {
  // As the webhook flags a payment for a rate the level mapping doesn't have: here the Society
  // made a new Artist rate on the Zeffy form, at the board's Artist price.
  const created = Math.floor(Date.now() / 1000) - 2 * 60 * 60;
  const amount = 5000;
  const payment = {
    ...recurringMembershipPayment,
    id: randomUUID(),
    created,
    amount,
    buyer: {
      ...recurringMembershipPayment.buyer,
      email: BUYER.email,
      first_name: BUYER.first,
      last_name: BUYER.last,
    },
    items: [
      {
        ...recurringMembershipPayment.items[0],
        amount,
        rate_id: randomUUID(),
        rate_title: "Artist",
      },
    ],
    recurring: recurringMembershipPayment.recurring && {
      ...recurringMembershipPayment.recurring,
      current_period_start: created,
      current_period_end: created + 365 * 24 * 60 * 60,
    },
  };
  const parsed = parseMembershipPayment(payment);
  if (!parsed.ok) throw new Error(`The payment can't be read: ${parsed.problem}`);
  const { error } = await service().rpc("flag_zeffy_payment", {
    p_zeffy_payment_id: payment.id,
    p_reason: "unmapped_rate",
    p_profile_id: null,
    p_level: null,
    p_amount_cents: payment.amount,
    p_currency: payment.currency,
    p_paid_at: new Date(created * 1000).toISOString(),
    p_zeffy_details: parsed.payment,
  });
  expect(error, error?.message).toBeNull();

  await signIn(page, ADMIN, "/admin/payments");
  await shoot(page, page.getByRole("region", { name: "Waiting for review" }), "payment-review");
  await shoot(page, page.getByRole("region", { name: "Level mapping" }), "level-mapping");
});

test("roles", async ({ page }) => {
  await signIn(page, ADMIN, "/admin/roles");
  const main = page.getByRole("main");
  // The roles, down to the end of the people with roles, with the page's own space below them.
  // The seed's venue director (scripts/fixtures/venue-directors.mts) has a shot of their own.
  const top = (await main.boundingBox())?.y ?? 0;
  const people = await page.getByRole("region", { name: "People with roles" }).boundingBox();
  if (!people) throw new Error("No people with roles on the Roles screen");
  await shoot(page, main, "roles", { margin: 0, maxHeight: people.y + people.height + 48 - top });
  await shoot(page, page.getByRole("region", { name: "Venue directors" }), "roles-venue-directors");
});

test("the classifieds queue", async ({ page }) => {
  await signIn(page, MODERATOR, "/admin/classifieds");
  const listing = page
    .getByRole("region", { name: "Waiting for review" })
    .getByRole("listitem")
    .first();
  await shoot(page, listing, "classifieds-listing");
  await listing.getByRole("button", { name: "Reject" }).click();
  await listing
    .getByLabel("Reason for the poster")
    .fill("Please add the town where the group rehearses, then post it again.");
  await shoot(page, listing, "classifieds-reject");
});

test("the artist listings", async ({ page }) => {
  await signIn(page, ADMIN, "/admin/artists");
  const main = page.getByRole("main");
  await expect(main.getByRole("button", { name: "Show again: Backroad Walsh" })).toBeVisible();
  await shoot(page, main, "artist-listings", { margin: 0 });
});

test("members-only files", async ({ page }) => {
  await signIn(page, EDITOR, "/admin/files");
  const upload = page.getByRole("region", { name: "Upload a file" });
  await upload.getByLabel("File").setInputFiles({
    name: "board-minutes-november.pdf",
    mimeType: "application/pdf",
    // A made-up file of about 180 KB: only its name and size show.
    buffer: Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(180 * 1024, " ")]),
  });
  await upload.getByLabel("Name").fill(FILE_TITLE);
  await upload.getByLabel("Every member, at any level").check();
  await upload.getByRole("button", { name: "Upload file" }).click();
  await expect(upload.getByText(`Added "${FILE_TITLE}"`)).toBeVisible();
  await shoot(page, page.getByRole("main"), "files", { margin: 0 });
});

test("the monthly digest @blog-shown", async ({ page, request }) => {
  // Three posts in a month of their own, two months ago, as the Studio would publish them.
  const now = new Date();
  const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 2, 1));
  const posts = [
    {
      slug: "guide-blues-challenge-recap",
      title: "Blues Challenge recap: a night to remember",
      category: "recap",
      excerpt: "Four bands, a packed room and a jam that ran past midnight.",
      day: 6,
      audience: "everyone",
    },
    {
      slug: "guide-harmonica-workshop",
      title: "Harmonica workshop for beginners",
      category: "education",
      excerpt: "Bring a harmonica in C and learn your first twelve-bar blues.",
      day: 14,
      audience: "everyone",
    },
    {
      slug: "guide-board-meeting-notes",
      title: "Notes from the board meeting",
      category: "society-news",
      excerpt: "The budget, volunteer roles and next year's events.",
      day: 21,
      audience: "members",
    },
  ];
  const response = await request.post(
    `${SANITY_STAND_IN_URL}/v2026-11-26/data/mutate/development`,
    {
      headers: { authorization: "Bearer e2e-stand-in-write-token" },
      data: {
        mutations: posts.map((post) => ({
          createOrReplace: {
            _id: `post-${post.slug}`,
            _type: "post",
            title: post.title,
            slug: { _type: "slug", current: post.slug },
            category: post.category,
            excerpt: post.excerpt,
            body: [
              {
                _type: "block",
                _key: "b1",
                style: "normal",
                markDefs: [],
                children: [{ _type: "span", _key: "s1", text: post.excerpt, marks: [] }],
              },
            ],
            visibility: { _type: "visibility", audience: post.audience },
            includeInDigest: true,
            // Midday in Central Time.
            publishedAt: new Date(month.getTime() + (post.day - 1) * DAY + 18 * 60 * 60 * 1000),
          },
        })),
      },
    },
  );
  expect(response.status(), await response.text()).toBe(200);

  try {
    await signIn(page, EDITOR, `/admin/digest?month=${month.toISOString().slice(0, 7)}`);
    const main = page.getByRole("main");
    const preview = main.locator("iframe");
    await expect(preview.contentFrame().getByText(posts[0].title)).toBeVisible();
    // The page down to the newsletter's preview, then the preview on its own.
    const top = (await main.boundingBox())!;
    const previewBox = (await preview.boundingBox())!;
    await shoot(page, main, "digest", { margin: 0, maxHeight: previewBox.y - top.y });
    // A frame's page shows only in a screenshot of the frame itself.
    await savePng(await preview.screenshot({ animations: "disabled" }), "digest-newsletter");
  } finally {
    await deleteFromStandIn(
      request,
      posts.map((post) => `post-${post.slug}`),
    );
  }
});
