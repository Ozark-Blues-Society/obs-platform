// @vitest-environment node
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { evaluate, parse } from "groq-js";
import { afterAll, describe, expect, it } from "vitest";
import { eventWeekday } from "@/lib/society-time";
import { siteSettings } from "@/sanity/schemas/documents/site-settings";
import { studioMessages } from "@/sanity/test-workspace";
import { importFile, starterDocuments } from "./starter-content.mts";

const EMAIL = "society@example.org";
const FORM = "https://www.zeffy.com/en-US/ticketing/your-form-name";
const DOCUMENTS = starterDocuments({ email: EMAIL, membershipFormUrl: FORM });
const [SETTINGS, ...SAMPLES] = DOCUMENTS;
const DOC = readFileSync(new URL("../../docs/launch/starter-content.md", import.meta.url), "utf8");

const sample = (id: string) => SAMPLES.find(({ _id }) => _id === id)!;

describe("the starter content", () => {
  it("passes the Studio's validation, with every reference pointing at one of its documents", async () => {
    expect(await studioMessages(DOCUMENTS)).toEqual([]);
  });

  it("fills in Site settings with the values given and what the Studio would start it with", () => {
    expect(SETTINGS).toMatchObject({
      _id: "siteSettings",
      _type: "siteSettings",
      email: EMAIL,
      membershipFormUrl: FORM,
      // An import skips the Studio's initial values: without them the benefits table is empty.
      ...(siteSettings.initialValue as object),
    });
    expect((SETTINGS.socialLinks as { platform: string }[]).map((link) => link.platform)).toEqual([
      "facebook",
      "instagram",
      "youtube",
    ]);
  });

  it("marks every sample by its ID and its title, so the delete command finds it", () => {
    expect(SAMPLES.map(({ _type }) => _type).sort()).toEqual([
      ...Array(5).fill("event"),
      ...Array(4).fill("post"),
      ...Array(2).fill("venue"),
    ]);
    expect(new Set(DOCUMENTS.map(({ _id }) => _id)).size).toBe(DOCUMENTS.length);
    for (const { _id, title, name, slug } of SAMPLES) {
      expect(_id).toMatch(/^sample-/);
      expect(title ?? name, _id).toMatch(/^Sample: /);
      expect((slug as { current: string }).current, _id).toMatch(/^sample-/);
    }
  });

  it("dates every sample in 2027, in Central Time", () => {
    const newYear = Date.parse("2027-01-01T06:00:00Z");
    for (const { _id, _type, start, publishedAt } of SAMPLES) {
      if (_type === "venue") continue;
      expect(Date.parse((start ?? publishedAt) as string), _id).toBeGreaterThanOrEqual(newYear);
    }
    // 7 PM on Thursday, January 7, in Central Standard Time.
    expect(sample("sample-event-weekly-jam").start).toBe("2027-01-08T01:00:00.000Z");
    // The weekdays the samples' titles and text give.
    const weekday = (id: string) => eventWeekday(sample(id).start as string);
    expect(weekday("sample-event-weekly-jam")).toBe("Thu");
    expect(weekday("sample-event-first-friday")).toBe("Fri");
    expect(weekday("sample-event-concert")).toBe("Sat");
  });

  it("gives the items of every list keys of their own, as the Studio needs to edit them", () => {
    const check = (value: unknown, path: string) => {
      if (Array.isArray(value) && value.some((item) => typeof item === "object")) {
        const keys = value.map((item) => (item as { _key?: string })._key);
        expect(keys, path).not.toContain(undefined);
        expect(new Set(keys).size, path).toBe(keys.length);
      }
      if (value !== null && typeof value === "object") {
        for (const [key, inner] of Object.entries(value)) check(inner, `${path}.${key}`);
      }
    };
    for (const document of DOCUMENTS) check(document, document._id);
  });
});

describe("docs/launch/starter-content.md", () => {
  it("deletes every sample, with its unpublished edits and copies, and nothing real", async () => {
    const query = /^ *SAMPLES='(.*)'$/m.exec(DOC)?.[1];
    if (!query) throw new Error("The doc has no SAMPLES='...' line");
    const edits = SAMPLES.map((document) => ({
      ...document,
      _id: `drafts.${document._id}`,
      ...("title" in document && { title: "Edited in the Studio" }),
    }));
    const copies = [
      { ...sample("sample-event-concert"), _id: "4f1c2b7e-copied-event" },
      { ...sample("sample-venue-music-hall"), _id: "drafts.9d3e5a10-copied-venue" },
    ];
    const real = [
      SETTINGS,
      { ...SETTINGS, _id: "drafts.siteSettings" },
      { _id: "7b2f-event", _type: "event", title: "Blues Sample: one night only" },
      { _id: "drafts.5c1d-sample-event", _type: "event", title: "Delta samples" },
      { _id: "3e8a-venue", _type: "venue", name: "The Sample Room" },
      { _id: "6a9c-untitled", _type: "post" },
    ];
    const found = await evaluate(parse(query), {
      dataset: [...real, ...SAMPLES, ...edits, ...copies],
    });
    const ids = ((await found.get()) as { _id: string }[]).map(({ _id }) => _id);
    expect(ids.sort()).toEqual([...SAMPLES, ...edits, ...copies].map(({ _id }) => _id).sort());
  });

  it("gives the counts the Sanity CLI will print", () => {
    expect(DOC).toContain(`\`Imported ${DOCUMENTS.length} documents\``);
    expect(DOC).toContain(`\`Deleted ${SAMPLES.length} documents\``);
  });
});

describe("pnpm content:starter", () => {
  const dir = mkdtempSync(join(tmpdir(), "starter-content-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const script = fileURLToPath(new URL("./write-starter-content.mts", import.meta.url));

  /** Runs the command as Parker's laptop does: plain Node, with none of Vitest's import handling. */
  function run(name: string, ...args: string[]) {
    const file = join(dir, name);
    const { status, stdout, stderr } = spawnSync(
      process.execPath,
      ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", script, "--out", file, ...args],
      { encoding: "utf8" },
    );
    return { status, stdout, stderr, file };
  }

  it("writes one document to a line, with the form's address as the site uses it", () => {
    const { status, stdout, stderr, file } = run(
      "written.ndjson",
      "--email",
      ` ${EMAIL} `,
      "--membership-form",
      `${FORM}?utm_source=share`,
    );
    expect({ status, stderr }).toEqual({ status: 0, stderr: "" });
    expect(stdout).toMatch(
      /^Wrote 12 documents to .*written\.ndjson: Site settings and 11 samples/,
    );
    const text = readFileSync(file, "utf8");
    expect(text).toBe(importFile(DOCUMENTS));
    expect(
      text
        .trimEnd()
        .split("\n")
        .map((line) => JSON.parse(line)),
    ).toEqual(DOCUMENTS);
  });

  it("writes nothing without both values, or with one it can't use", () => {
    for (const args of [
      [],
      ["--email", EMAIL],
      ["--membership-form", FORM],
      ["--email", "society", "--membership-form", FORM],
      ["--email", EMAIL, "--membership-form", "https://example.org/ticketing/your-form-name"],
      ["--email", EMAIL, "--membership-form", FORM, "--replace"],
    ]) {
      const { status, stderr, file } = run("refused.ndjson", ...args);
      expect(status, args.join(" ")).toBe(1);
      expect(stderr).toContain("Nothing was written.");
      expect(stderr).toContain("Usage: pnpm content:starter --email");
      expect(existsSync(file)).toBe(false);
    }
  });
});
