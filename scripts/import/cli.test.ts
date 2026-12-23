// @vitest-environment node
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { runCli } from "./cli.mts";
import { otherMapping, SAMPLE_FILE, sampleMapping } from "./fixtures/sample.mts";
import type { ImportStore } from "./run.mts";

const NOW = new Date("2026-12-11T18:00:00Z");
const dir = mkdtempSync(join(tmpdir(), "clubexpress-cli-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const file = (name: string, text: string) => {
  const path = join(dir, name);
  writeFileSync(path, text);
  return path;
};

/** The sample with its levels filled in, as docs/clubexpress-import.md says. */
const SAMPLE = [SAMPLE_FILE, "--mapping", file("levels.json", JSON.stringify(sampleMapping()))];

const LOCAL = {
  NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
  SUPABASE_SECRET_KEY: "sb_secret_test",
};

/** Runs the command with a store where nobody has an account yet, noting what it writes. */
async function run(argv: string[], env: Record<string, string> = {}, failing = false) {
  let printed = "";
  const opened: string[] = [];
  const writes: string[] = [];
  const store = (url: string, key: string): ImportStore => {
    opened.push(`${url} ${key}`);
    return {
      profilesWithEmail: async () => [],
      importPayment: async () => null,
      createAccount: async (email) => {
        writes.push("account");
        if (failing) throw new Error("Making the account failed: 500 unexpected_failure");
        return { id: email };
      },
      recordImport: async () => {
        writes.push("membership");
        return "imported";
      },
    };
  };
  const code = await runCli({ argv, env, now: NOW, store, print: (text) => (printed += text) });
  return { code, printed, opened, writes };
}

describe("runCli", () => {
  it("explains its arguments", async () => {
    expect((await run(["--help"])).code).toBe(0);
    for (const argv of [[], [SAMPLE_FILE, SAMPLE_FILE], [SAMPLE_FILE, "--writ"]]) {
      const { code, printed } = await run(argv);
      expect(code, argv.join(" ")).toBe(2);
      expect(printed).toContain("Usage: pnpm import:clubexpress <export.csv>");
    }
  });

  it("checks only the file when no Supabase project is set", async () => {
    const { code, printed, opened } = await run(SAMPLE);
    expect(code).toBe(0);
    expect(printed).toContain("ClubExpress import: DRY RUN, nothing was written");
    expect(printed).toContain(
      "Not checked: NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY isn't set",
    );
    expect(opened).toEqual([]);
  });

  it("won't write without a project, or to one that isn't on this computer unless it's named", async () => {
    const noProject = await run([...SAMPLE, "--write"]);
    expect([noProject.code, noProject.printed]).toEqual([
      1,
      "--write needs NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY set.\n",
    ]);

    const remote = { ...LOCAL, NEXT_PUBLIC_SUPABASE_URL: "https://abcd.supabase.co" };
    for (const argv of [
      SAMPLE,
      [...SAMPLE, "--write"],
      [...SAMPLE, "--write", "--allow-host", "efgh.supabase.co"],
    ]) {
      const refused = await run(argv, remote);
      expect(refused.code, argv.join(" ")).toBe(1);
      expect(refused.printed).toContain(
        "NEXT_PUBLIC_SUPABASE_URL is abcd.supabase.co, not a Supabase stack on this computer.",
      );
      expect(refused.printed).toContain("pass --allow-host abcd.supabase.co.");
      expect(refused.opened).toEqual([]);
    }
    const named = await run([...SAMPLE, "--write", "--allow-host", "abcd.supabase.co"], remote);
    expect(named.code).toBe(0);
    expect(named.opened).toEqual(["https://abcd.supabase.co sb_secret_test"]);
  });

  it("dry-runs and writes against a local stack", async () => {
    const dry = await run(SAMPLE, LOCAL);
    expect(dry.code).toBe(0);
    expect(dry.printed).toContain("  11 new accounts, 0 memberships added");
    expect(dry.printed).toContain("1 left out (ended more than 5 years ago)");
    expect(dry.opened).toEqual(["http://127.0.0.1:54321 sb_secret_test"]);
    expect(dry.writes, "a dry run writes nothing").toEqual([]);

    const written = await run([...SAMPLE, "--write"], {
      ...LOCAL,
      NEXT_PUBLIC_SUPABASE_URL: "http://localhost:54321/",
    });
    expect(written.code).toBe(0);
    expect(written.printed).toMatch(/^Importing 11 members\.\.\.\nClubExpress import: WRITING/);
    expect(written.printed).toContain("\nWritten\n  11 new accounts");
    // An account and a membership for each of the 11: merged and left-out rows get neither.
    expect(written.writes).toHaveLength(22);
  });

  it("ends with 1 when a member failed", async () => {
    const { code, printed } = await run([...SAMPLE, "--write"], LOCAL, true);
    expect(code).toBe(1);
    expect(printed).toContain("11 failed");
    expect(printed).toContain(
      "  Row 2 (member 10001): failed: Making the account failed: 500 unexpected_failure",
    );
  });

  it("stops at a missing file, a broken mapping or CSV, or a mapping that doesn't match", async () => {
    const missing = await run([join(dir, "none.csv")], LOCAL);
    expect(missing.code).toBe(1);
    expect(missing.printed).toContain("ENOENT");

    const mapping = file("bad-mapping.json", '{"columns": {}}');
    const badMapping = await run([SAMPLE_FILE, "--mapping", mapping], LOCAL);
    expect(badMapping.code).toBe(1);
    expect(badMapping.printed).toMatch(/^The mapping config has problems:/);

    const broken = await run([file("broken.csv", 'Email\n"x@example.com\n')], LOCAL);
    expect([broken.code, broken.printed]).toEqual([
      1,
      "Row 2 opens a quoted field that never closes.\n",
    ]);

    const encoded = join(dir, "windows-1252.csv");
    writeFileSync(
      encoded,
      Uint8Array.from([...Buffer.from("Email,First Name\nx@example.com,Jos"), 0xe9, 0x0a]),
    );
    const notUtf8 = await run([encoded], LOCAL);
    expect(notUtf8.code).toBe(1);
    expect(notUtf8.printed).toMatch(/^The file isn't UTF-8 text/);
    expect(notUtf8.opened).toEqual([]);

    const blocked = await run(
      [file("blocked.csv", "primary_email,member_type_name\nx@example.com,Member\n")],
      LOCAL,
    );
    expect(blocked.code).toBe(1);
    expect(blocked.printed).toContain('STOPPED: the file has no column "expiration_date"');
    expect(blocked.opened).toEqual([]);
  });

  it("imports no one with the default mapping, whose member types have no level yet", async () => {
    const { code, printed, writes } = await run([SAMPLE_FILE, "--write"], LOCAL);
    expect(code).toBe(0);
    expect(printed).toContain("Mapping: scripts/import/clubexpress-mapping.json (the default)");
    expect(printed).toContain("  22 rows: 0 can be imported, 2 merged into another row");
    expect(writes).toEqual([]);
  });

  it("reads the columns a mapping passed with --mapping names", async () => {
    const config = otherMapping((other) => {
      other.columns = { email: "E-mail", memberType: "Membership", expiresOn: "Valid Until" };
      other.dateFormat = "YYYY-MM-DD";
    });
    const mapping = file("mapping.json", JSON.stringify(config));
    const csv = file(
      "other.csv",
      "E-mail,Membership,Valid Until\nx@example.com,Sponsor,2027-05-31\n",
    );
    const { code, printed } = await run([csv, "--mapping", mapping]);
    expect(code).toBe(0);
    expect(printed).toContain(`Mapping: ${mapping}`);
    expect(printed).toContain("  By level: Individual 0, Band 0, Business 0, Sponsor 1");
  });
});
