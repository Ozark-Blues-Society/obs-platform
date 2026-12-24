// @vitest-environment node
import { evaluate, parse } from "groq-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  sanityFetch: vi.fn(),
  getDynamicFetchOptions: vi.fn(async () => ({ perspective: "published", stega: false })),
  cacheLife: vi.fn(),
  isConfigured: true,
}));
vi.mock("next/cache", () => ({ cacheLife: mocks.cacheLife }));
// next-sanity/live only runs in React Server Components (see ../live.test.ts).
vi.mock("../live", () => ({
  sanityFetch: mocks.sanityFetch,
  getDynamicFetchOptions: mocks.getDynamicFetchOptions,
}));
vi.mock("../env", () => ({
  get isConfigured() {
    return mocks.isConfigured;
  },
}));

const { BOARD_MEMBERS_QUERY, getBoardMembers, listBoardMembers, parseBoardMembers } =
  await import("./board");

/** `text` followed by invisible edit markers, as a preview sends it (@vercel/stega's encoding). */
function withEditMarker(text: string): string {
  const digits = [0x200b, 0x200c, 0x200d, 0xfeff].map((code) => String.fromCharCode(code));
  const bytes = new TextEncoder().encode(JSON.stringify({ origin: "sanity.io", href: "/studio" }));
  const marker = [...bytes]
    .map((byte) => [6, 4, 2, 0].map((shift) => digits[(byte >> shift) & 3]).join(""))
    .join("");
  return `${text}${digits[0].repeat(4)}${marker}`;
}

const PHOTO = "image-Tb9Ew8CXIwaY6R1kjMvI0uRR-600x600-jpg";

const person = (id: string, name: string, extra: object = {}) => ({
  _id: id,
  _type: "person",
  name,
  ...extra,
});

beforeEach(() => {
  mocks.isConfigured = true;
  mocks.sanityFetch.mockReset();
  mocks.cacheLife.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("BOARD_MEMBERS_QUERY", () => {
  it("lists the people on the board by their order, then name, those without an order last", async () => {
    const dataset = [
      person("treasurer", "Ray Ortiz", { boardMember: true, boardOrder: 2, role: "Treasurer" }),
      person("unordered-b", "Bea Lane", { boardMember: true }),
      person("president", "Dee Harmon", { boardMember: true, boardOrder: 1 }),
      person("unordered-a", "al Moss", { boardMember: true }),
      person("author", "Sam Rivers", { boardMember: false, boardOrder: 0 }),
      person("team", "Communications Team"),
      { _id: "sponsor-1", _type: "sponsor", name: "Old Mill", boardMember: true },
    ];
    const result = await (await evaluate(parse(BOARD_MEMBERS_QUERY), { dataset })).get();
    // Which of a document and its draft counts is the perspective's business (Sanity's).
    expect(result.map((row: { _id: string }) => row._id)).toEqual([
      "president",
      "treasurer",
      "unordered-a",
      "unordered-b",
    ]);
    expect(result[1]).toEqual({
      _id: "treasurer",
      name: "Ray Ortiz",
      role: "Treasurer",
      bio: null,
      photo: null,
    });
  });
});

describe("parseBoardMembers", () => {
  it("gives each person's name, role, bio and photo, the photo's alt text falling back to the name", () => {
    expect(
      parseBoardMembers([
        {
          _id: "president",
          name: "Dee Harmon",
          role: "President",
          bio: "Twelve years at the door table.",
          photo: { asset: { _ref: PHOTO }, alt: "" },
        },
        {
          _id: "treasurer",
          name: "Ray Ortiz",
          role: " ",
          bio: null,
          photo: { asset: { _ref: PHOTO }, alt: "Ray at the merch table" },
        },
        { _id: "no-photo", name: "Al Moss", photo: { asset: null } },
      ]),
    ).toEqual([
      {
        id: "president",
        name: "Dee Harmon",
        role: "President",
        bio: "Twelve years at the door table.",
        photo: { image: { asset: { _ref: PHOTO } }, alt: "Dee Harmon" },
      },
      {
        id: "treasurer",
        name: "Ray Ortiz",
        photo: { image: { asset: { _ref: PHOTO } }, alt: "Ray at the merch table" },
      },
      { id: "no-photo", name: "Al Moss" },
    ]);
  });

  it("skips anyone without a name or an id, and anything that isn't a person", () => {
    expect(
      parseBoardMembers([{ _id: "a", name: "  " }, { name: "No id" }, null, "Dee", 42]),
    ).toEqual([]);
    expect(parseBoardMembers(null)).toEqual([]);
    expect(parseBoardMembers({ _id: "a", name: "Not in a list" })).toEqual([]);
  });

  it("keeps a preview's edit markers on what people read, but not in the photo's alt text", () => {
    const name = withEditMarker("Dee Harmon");
    const [member] = parseBoardMembers([
      {
        _id: "president",
        name,
        role: withEditMarker("President"),
        photo: { asset: { _ref: PHOTO } },
      },
    ]);
    expect(member.name).toBe(name);
    expect(member.role).toBe(withEditMarker("President"));
    expect(member.photo?.alt).toBe("Dee Harmon");
  });
});

describe("getBoardMembers", () => {
  it("asks Sanity for this perspective, with or without preview markers", async () => {
    mocks.sanityFetch.mockResolvedValueOnce({ data: [{ _id: "president", name: "Dee Harmon" }] });

    expect(await getBoardMembers({ perspective: "drafts", stega: true })).toEqual([
      { id: "president", name: "Dee Harmon" },
    ]);
    expect(mocks.sanityFetch).toHaveBeenCalledExactlyOnceWith({
      query: BOARD_MEMBERS_QUERY,
      perspective: "drafts",
      stega: true,
    });
  });

  it("shows nobody without a Sanity project, and doesn't ask", async () => {
    mocks.isConfigured = false;

    expect(await getBoardMembers({ perspective: "published", stega: false })).toEqual([]);
    expect(mocks.sanityFetch).not.toHaveBeenCalled();
  });

  it("shows nobody for a few minutes when Sanity can't be read", async () => {
    mocks.sanityFetch.mockRejectedValueOnce(new Error("Sanity is down"));

    expect(await getBoardMembers({ perspective: "published", stega: false })).toEqual([]);
    expect(mocks.cacheLife).toHaveBeenCalledWith("minutes");
  });
});

describe("listBoardMembers", () => {
  it("reads what this request should see: published content, or drafts in a preview", async () => {
    mocks.getDynamicFetchOptions.mockResolvedValueOnce({ perspective: "drafts", stega: true });
    mocks.sanityFetch.mockResolvedValueOnce({ data: [] });

    expect(await listBoardMembers()).toEqual([]);
    expect(mocks.sanityFetch).toHaveBeenCalledWith(
      expect.objectContaining({ perspective: "drafts", stega: true }),
    );
  });
});
