import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";
import { clearInbox, emailsTo, signInLinkFor } from "./support/mailpit";
import { secretKey, SUPABASE_URL } from "./support/supabase-auth";

// The ClubExpress import (backlog G-1): the real command, `scripts/import/clubexpress.mts`, run
// against the local Supabase stack with a made-up export in the shape of the Society's real one.
// Everyone in it is synthetic: addresses @example.com, phones in the 555-01xx range kept for
// fiction. The addresses carry the run and the browser project, so runs in parallel never share a
// member, and each test deletes its members (payments first: a payment outlives its profile) when
// it ends.

const ADDRESS_PREFIX = "clubexpress.";
const DAY_MS = 24 * 60 * 60 * 1000;
const CENTRAL = "America/Chicago";

const HEADER =
  "member_number,last_name,first_name,login_name,work_company,address1,address2,city,state,zip,country,phone,cell_phone,primary_email,member_type_name,membership_status_description,level,expiration_date";

type Row = {
  number: string;
  first: string;
  last: string;
  email: string;
  phone: string;
  type: string;
  household: "Primary" | "Secondary";
  /** MM/DD/YYYY; the export writes 5/3/2027 12:00:00 AM. */
  expires: string;
};

/** Writes an export and the mapping to read it with. Returns the command's arguments for them. */
function writeExport(dir: string, rows: Row[]): string[] {
  const lines = rows.map((r) => {
    const expires = `${r.expires.replace(/\b0/g, "")} 12:00:00 AM`;
    const address = `,"1 Sample Rd, Apt 2",,Fayetteville,AR,72701,United States`;
    return `${r.number},${r.last},${r.first},login${r.number},${address},,${r.phone},${r.email},${r.type},Active,${r.household},${expires}`;
  });
  const path = join(dir, "export.csv");
  writeFileSync(path, `${HEADER}\r\n${lines.join("\r\n")}\r\n`);

  // The default mapping with levels filled in, as docs/clubexpress-import.md says. These are made
  // up: Parker confirms the real ones.
  const mapping = JSON.parse(
    readFileSync(resolve("scripts/import/clubexpress-mapping.json"), "utf8"),
  );
  Object.assign(mapping.levels, {
    Member: "individual",
    "Musician Member": "artist",
    Family: "individual",
    "Friend of OBS": "sponsor",
  });
  const mappingPath = join(dir, "mapping.json");
  writeFileSync(mappingPath, JSON.stringify(mapping));
  return [path, "--mapping", mappingPath];
}

const centralParts = (instant: Date) =>
  Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: CENTRAL,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(instant)
      .map((part) => [part.type, part.value]),
  );

/** The Society's calendar date `days` from now, as the export writes it: MM/DD/YYYY. */
function exportDate(days: number): string {
  const { month, day, year } = centralParts(new Date(Date.now() + days * DAY_MS));
  return `${month}/${day}/${year}`;
}

/** "03/31/2027 23:59:59.999": a timestamp as the Society's clocks show it, to the millisecond. */
function onSocietyClock(timestamp: string): string {
  const instant = new Date(timestamp);
  const { month, day, year, hour, minute, second } = centralParts(instant);
  const ms = String(instant.getUTCMilliseconds()).padStart(3, "0");
  return `${month}/${day}/${year} ${hour}:${minute}:${second}.${ms}`;
}

const longDate = (timestamp: string) =>
  new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: CENTRAL }).format(
    new Date(timestamp),
  );

function adminClient(): SupabaseClient {
  return createClient(SUPABASE_URL, secretKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Runs the import as the docs say, against the local stack, and returns its exit code and output. */
function runImport(...args: string[]): { code: number | null; output: string } {
  const result = spawnSync(
    process.execPath,
    [
      "--disable-warning=MODULE_TYPELESS_PACKAGE_JSON",
      resolve("scripts/import/clubexpress.mts"),
      ...args,
    ],
    {
      encoding: "utf8",
      env: {
        ...process.env,
        NEXT_PUBLIC_SUPABASE_URL: SUPABASE_URL,
        SUPABASE_SECRET_KEY: secretKey(),
      },
      timeout: 60_000,
    },
  );
  return { code: result.status, output: `${result.stdout}${result.stderr}` };
}

/** Deletes the members whose address starts with `prefix`, payments first. */
async function deleteMembers(admin: SupabaseClient, prefix: string) {
  const { data, error } = await admin.from("profiles").select("id").like("email", `${prefix}%`);
  expect(error).toBeNull();
  for (const { id } of data ?? []) {
    const { error: paymentsError } = await admin.from("payments").delete().eq("profile_id", id);
    expect(paymentsError).toBeNull();
    const { error: deleteError } = await admin.auth.admin.deleteUser(id);
    expect(deleteError).toBeNull();
  }
}

/** A made-up export in a folder of its own, its members' address prefix, and the clean-up. */
async function withExport(testInfo: TestInfo, run: (dir: string, prefix: string) => Promise<void>) {
  const prefix = `${ADDRESS_PREFIX}${testInfo.project.name}.${randomBytes(4).toString("hex")}.`;
  const dir = mkdtempSync(join(tmpdir(), "clubexpress-e2e-"));
  try {
    await run(dir, prefix);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    await deleteMembers(adminClient(), prefix);
  }
}

test("the import makes each member's account with the export's membership, once, and emails no one", async ({
  request,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "No page: runs once, in the desktop project");
  await withExport(testInfo, async (dir, prefix) => {
    const row = (name: string, change: Partial<Row>): Row => ({
      number: "",
      first: name,
      last: "Testrow",
      email: `${prefix}${name.toLowerCase()}@example.com`,
      phone: "",
      type: "Member",
      household: "Primary",
      expires: exportDate(200),
      ...change,
    });
    const avis = row("Avis", { number: "90001", phone: "(479) 555-0171" });
    const bram = row("Bram", {
      number: "90002",
      type: "Musician Member",
      phone: "555-0172",
      expires: exportDate(-400),
    });
    const cass = row("Cass", { number: "A1", type: "Friend of OBS", expires: exportDate(100) });
    // A household on one address, and another of its members with an address of their own.
    const gail = row("Gail", { number: "90007", type: "Family", expires: exportDate(150) });
    const finn: Row = { ...gail, number: "90006", first: "Finn", household: "Secondary" };
    const iris: Row = {
      ...finn,
      number: "90009",
      first: "Iris",
      email: `${prefix}iris@example.com`,
    };
    const rows = [
      avis,
      bram,
      cass,
      row("Dov", { number: "90004", type: "Lifetime" }),
      // Ended 6 years ago: past the Society's 5-year record limit (decision 0033).
      row("Edda", { number: "90005", expires: exportDate(-6 * 366) }),
      finn,
      gail,
      row("Hal", { number: "90008", email: "" }),
      iris,
      // Avis's old record, from before she joined again.
      { ...avis, number: "80001", email: avis.email.toUpperCase(), expires: exportDate(-300) },
    ];
    const imported = [avis, bram, cass, gail, iris];
    const args = writeExport(dir, rows);
    const admin = adminClient();
    const members = async () => {
      const { data, error } = await admin
        .from("profiles")
        .select(
          "id, email, first_name, last_name, phone, level, status, expires_at, joined_at, auto_renew, notes",
        )
        .like("email", `${prefix}%`)
        .order("email");
      expect(error).toBeNull();
      return data ?? [];
    };
    for (const each of imported) await clearInbox(request, each.email);

    // The dry run reads, says what it would do, and writes nothing.
    const dry = runImport(...args);
    expect(dry.code, dry.output).toBe(0);
    expect(dry.output).toContain("ClubExpress import: DRY RUN, nothing was written");
    expect(dry.output).toContain(
      "10 rows: 5 can be imported, 2 merged into another row (the same email address), 2 can't, 1 left out (ended more than 5 years ago)",
    );
    expect(dry.output).toContain(
      'Row 5 (member 90004), active: member type "Lifetime" isn\'t in the mapping',
    );
    expect(dry.output).toContain("Row 9 (member 90008), active: no email address");
    expect(dry.output).toContain(
      "Row 7 (member 90006): merged into row 8 (member 90007), the primary household member's, which ends the same day; the names differ",
    );
    expect(dry.output).toContain(
      "Row 11 (member 80001): merged into row 2 (member 90001), which ends later\n",
    );
    expect(dry.output).toContain("Left out: the membership ended more than 5 years ago");
    expect(dry.output).toContain("  5 new accounts, 0 memberships added");
    expect(dry.output, "the report names no one").not.toContain(prefix);
    expect(await members()).toEqual([]);

    const written = runImport(...args, "--write");
    expect(written.code, written.output).toBe(0);
    expect(written.output).toContain("\nWritten\n  5 new accounts");

    const accounts = await members();
    expect(accounts, "one for each address with a membership to import").toHaveLength(5);
    expect(
      accounts.map((m) => [
        m.email,
        m.first_name,
        m.last_name,
        m.phone,
        m.level,
        m.status,
        m.auto_renew,
        m.notes,
      ]),
    ).toEqual([
      [avis.email, "Avis", "Testrow", "(479) 555-0171", "individual", "active", false, null],
      // Seven digits aren't a phone number My Account accepts.
      [bram.email, "Bram", "Testrow", null, "artist", "lapsed", false, null],
      [cass.email, "Cass", "Testrow", null, "sponsor", "active", false, null],
      [gail.email, "Gail", "Testrow", null, "individual", "active", false, null],
      [iris.email, "Iris", "Testrow", null, "individual", "active", false, null],
    ]);
    // Each membership ends at the end of its last day, Central Time, as ClubExpress counts it: for
    // Avis, her newer record's.
    expect(accounts.map((m) => onSocietyClock(m.expires_at))).toEqual(
      imported.map((r) => `${r.expires} 23:59:59.999`),
    );

    const ids = accounts.map((m) => m.id);
    const { data: payments, error } = await admin
      .from("payments")
      .select("profile_id, kind, amount_cents, level, paid_at, period_end, welcome_due")
      .in("profile_id", ids);
    expect(error).toBeNull();
    expect(payments).toHaveLength(5);
    for (const member of accounts) {
      const payment = payments?.find((p) => p.profile_id === member.id);
      expect(payment, member.email).toMatchObject({
        kind: "import",
        amount_cents: 0,
        level: member.level,
        welcome_due: false,
      });
      expect(Date.parse(payment?.period_end)).toBe(Date.parse(member.expires_at));
      // The export has no join date: joined the day the membership year started, as it was paid.
      expect(Date.parse(member.joined_at)).toBe(Date.parse(payment?.paid_at));
    }

    for (const id of ids) {
      const { data, error: userError } = await admin.auth.admin.getUserById(id);
      expect(userError).toBeNull();
      expect(data.user?.email_confirmed_at, "made confirmed: sign-ups are off").toBeTruthy();
    }

    // Again: nothing changes.
    const again = runImport(...args, "--write");
    expect(again.code, again.output).toBe(0);
    expect(again.output).toContain(
      "\nWritten\n  0 new accounts, 0 memberships added to accounts members already had, 5 already imported",
    );
    expect(await members()).toEqual(accounts);
    const { count } = await admin
      .from("payments")
      .select("id", { count: "exact", head: true })
      .in("profile_id", ids);
    expect(count).toBe(5);

    // The import emails nobody: how members hear about the new site is Parker's call.
    for (const { email } of imported) expect(await emailsTo(request, email), email).toEqual([]);
  });
});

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

async function signInByEmail(page: Page, request: Parameters<typeof clearInbox>[0], email: string) {
  await clearInbox(request, email);
  await page.goto("/sign-in?next=%2Faccount");
  const form = page.getByRole("region", { name: "Email me a sign-in link" });
  await form.getByLabel("Email address").fill(email);
  await form.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(form.getByRole("status")).toContainText("Check your email.");
  const link = await signInLinkFor(request, email);
  // The link points at the stack's site address: open it on the server under test instead.
  await page.goto(`${link.pathname}${link.search}`);
  await page.getByRole("button", { name: "Finish signing in" }).click();
  await expect(page).toHaveURL(/\/account$/);
}

test("an imported member signs in with an emailed link and finds their membership on My Account", async ({
  page,
  request,
}, testInfo) => {
  await withExport(testInfo, async (dir, prefix) => {
    const email = `${prefix}ember@example.com`;
    const expires = exportDate(150);
    const args = writeExport(dir, [
      {
        number: "90010",
        first: "Ember",
        last: "Testrow",
        email,
        phone: "(479) 555-0180",
        type: "Musician Member",
        household: "Primary",
        expires,
      },
    ]);
    const written = runImport(...args, "--write");
    expect(written.code, written.output).toBe(0);
    expect(written.output).toContain("\nWritten\n  1 new accounts");

    await signInByEmail(page, request, email);
    const card = page.getByRole("region", { name: "Artist member" });
    const { data } = await adminClient()
      .from("profiles")
      .select("expires_at, joined_at")
      .eq("email", email)
      .single();
    // The day the export says, written out.
    const [month, day, year] = expires.split("/").map(Number);
    expect(longDate(data?.expires_at)).toBe(
      new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "UTC" }).format(
        new Date(Date.UTC(year, month - 1, day)),
      ),
    );
    expect(await facts(card)).toEqual([
      ["Level", "Artist"],
      ["Status", "Active"],
      ["Renewal date", longDate(data?.expires_at)],
      ["Auto-renew", "Off"],
      // The export has no join date: the year this membership year started.
      ["Member since", onSocietyClock(data?.joined_at).slice(6, 10)],
    ]);
    // Nothing to manage on Zeffy yet: they renew online there, like anyone without a Zeffy payment.
    await expect(card.getByRole("link")).toHaveCount(0);
    await expect(card).toContainText(
      "To have your membership renew by itself each year, renew online and leave auto-renew on.",
    );
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, "no sideways scrolling").toBeLessThanOrEqual(0);
  });
});
