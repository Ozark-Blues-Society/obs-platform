// @vitest-environment node
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { evaluate, parse } from "groq-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  isConfigured: true,
  fetch: vi.fn(),
  sanityFetch: vi.fn(),
  cacheLife: vi.fn(),
}));
vi.mock("next/cache", () => ({ cacheLife: mocks.cacheLife }));
// next-sanity/live only runs in React Server Components (see sanity/live.test.ts).
vi.mock("../live", () => ({ client: { fetch: mocks.fetch }, sanityFetch: mocks.sanityFetch }));
vi.mock("../env", () => ({
  get isConfigured() {
    return mocks.isConfigured;
  },
}));

const {
  COORDINATOR_TIMEOUT_MS,
  VOLUNTEER_COORDINATOR_QUERY,
  coordinatorAddress,
  loadVolunteerCoordinator,
  volunteerSignupsOpen,
} = await import("./volunteer-coordinator");

const COORDINATOR = "coordinator@example.org";

async function runQuery(dataset: object[]) {
  return (await evaluate(parse(VOLUNTEER_COORDINATOR_QUERY), { dataset })).get();
}

beforeEach(() => {
  mocks.isConfigured = true;
  mocks.fetch.mockReset();
  mocks.sanityFetch.mockReset();
  mocks.cacheLife.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("VOLUNTEER_COORDINATOR_QUERY", () => {
  it("gives the published Site settings' address, not an editor's unpublished draft", async () => {
    const settings = { _id: "siteSettings", _type: "siteSettings" };
    expect(await runQuery([{ ...settings, volunteerCoordinatorEmail: COORDINATOR }])).toBe(
      COORDINATOR,
    );
    expect(
      await runQuery([
        settings,
        { ...settings, _id: "drafts.siteSettings", volunteerCoordinatorEmail: COORDINATOR },
      ]),
    ).toBeNull();
    expect(await runQuery([])).toBeNull();
  });
});

describe("coordinatorAddress", () => {
  it("takes an email address, trimmed, and nothing else", () => {
    expect(coordinatorAddress(` ${COORDINATOR} `)).toBe(COORDINATOR);
    for (const value of [null, undefined, "", " ", "coordinator", "a b@example.org", 42, {}]) {
      expect(coordinatorAddress(value), String(value)).toBeNull();
    }
  });
});

describe("loadVolunteerCoordinator", () => {
  it("asks Sanity's API, not its cached CDN, for the published address, and gives up after a few seconds", async () => {
    mocks.fetch.mockResolvedValue(` ${COORDINATOR}\n`);

    expect(await loadVolunteerCoordinator()).toBe(COORDINATOR);
    expect(mocks.fetch).toHaveBeenCalledExactlyOnceWith(
      VOLUNTEER_COORDINATOR_QUERY,
      {},
      { perspective: "published", stega: false, useCdn: false, timeout: COORDINATOR_TIMEOUT_MS },
    );
  });

  it("is null while there's no address, or what's there isn't one", async () => {
    for (const value of [null, undefined, "", "not an address"]) {
      mocks.fetch.mockResolvedValueOnce(value);
      expect(await loadVolunteerCoordinator(), String(value)).toBeNull();
    }
  });

  it("is null without a Sanity project, and doesn't ask", async () => {
    mocks.isConfigured = false;

    expect(await loadVolunteerCoordinator()).toBeNull();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("lets a failed read fail, so the sign-up isn't lost without a word", async () => {
    mocks.fetch.mockRejectedValue(new Error("Sanity is down"));

    await expect(loadVolunteerCoordinator()).rejects.toThrow("Sanity is down");
  });
});

describe("volunteerSignupsOpen", () => {
  it("is open while the published settings have an address, through Sanity Live's cache", async () => {
    mocks.sanityFetch.mockResolvedValueOnce({ data: COORDINATOR });
    expect(await volunteerSignupsOpen()).toBe(true);
    expect(mocks.sanityFetch).toHaveBeenCalledExactlyOnceWith({
      query: VOLUNTEER_COORDINATOR_QUERY,
      perspective: "published",
      stega: false,
    });

    mocks.sanityFetch.mockResolvedValueOnce({ data: null });
    expect(await volunteerSignupsOpen()).toBe(false);
    mocks.sanityFetch.mockResolvedValueOnce({ data: "coordinator" });
    expect(await volunteerSignupsOpen()).toBe(false);
  });

  it("is closed without a Sanity project, and doesn't ask", async () => {
    mocks.isConfigured = false;

    expect(await volunteerSignupsOpen()).toBe(false);
    expect(mocks.sanityFetch).not.toHaveBeenCalled();
  });

  it("is closed for a few minutes when Sanity can't be read", async () => {
    mocks.sanityFetch.mockRejectedValueOnce(new Error("Sanity is down"));

    expect(await volunteerSignupsOpen()).toBe(false);
    expect(mocks.cacheLife).toHaveBeenCalledWith("minutes");
    expect(console.error).toHaveBeenCalled();
  });
});

const ROOT = join(import.meta.dirname, "../..");

/** The site's source files in `folder` (from the repository's root), tests left out. */
function sourceFiles(folder: string): string[] {
  return readdirSync(join(ROOT, folder)).flatMap((name) => {
    const path = join(folder, name);
    if (statSync(join(ROOT, path)).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx|mts)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

describe("the coordinator's address", () => {
  // Visitors never see it: nothing reads it but this module. Other queries of Site settings list
  // the fields they read, so a new one can't pick it up by accident.
  it("is read only here, and stored only in Site settings' schema", () => {
    const readers = ["app", "components", "lib", "sanity", "emails"]
      .flatMap(sourceFiles)
      .filter((file) =>
        readFileSync(join(ROOT, file), "utf8").includes("volunteerCoordinatorEmail"),
      );
    expect(readers.map((file) => relative(".", file)).sort()).toEqual([
      "sanity/content/volunteer-coordinator.ts",
      "sanity/schemas/documents/site-settings.ts",
    ]);
  });
});
