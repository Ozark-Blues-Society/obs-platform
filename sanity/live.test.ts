import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const headers = vi.hoisted(() => ({
  draftMode: vi.fn(),
  cookies: vi.fn(),
}));
vi.mock("next/headers", () => headers);
const cacheLife = vi.hoisted(() => vi.fn());
vi.mock("next/cache", () => ({ cacheLife }));

// next-sanity/live only works in React Server Components, so stand in for it here. The perspective
// resolver reads the cookie the Presentation tool sets when an editor switches perspective.
const read = vi.hoisted(() => vi.fn());
const live = vi.hoisted(() => ({
  defineLive: () => ({ sanityFetch: read, SanityLive: () => null }),
  resolvePerspectiveFromCookies: vi.fn(),
}));
vi.mock("next-sanity/live", () => live);

const { getDynamicFetchOptions, sanityFetch, sanityFetchForMenus, SANITY_TIMEOUT_MS } =
  await import("./live");

describe("getDynamicFetchOptions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("reads published content, without edit markers, outside draft mode", async () => {
    headers.draftMode.mockResolvedValue({ isEnabled: false });

    await expect(getDynamicFetchOptions()).resolves.toEqual({
      perspective: "published",
      stega: false,
    });
    expect(headers.cookies).not.toHaveBeenCalled();
  });

  it("reads drafts, with edit markers, in draft mode", async () => {
    const jar = { get: () => undefined };
    headers.draftMode.mockResolvedValue({ isEnabled: true });
    headers.cookies.mockResolvedValue(jar);
    live.resolvePerspectiveFromCookies.mockResolvedValue("drafts");

    await expect(getDynamicFetchOptions()).resolves.toEqual({
      perspective: "drafts",
      stega: true,
    });
    expect(live.resolvePerspectiveFromCookies).toHaveBeenCalledWith({ cookies: jar });
  });

  it("follows the perspective an editor picks in the Presentation tool", async () => {
    headers.draftMode.mockResolvedValue({ isEnabled: true });
    headers.cookies.mockResolvedValue({});
    live.resolvePerspectiveFromCookies.mockResolvedValue("published");

    await expect(getDynamicFetchOptions()).resolves.toEqual({
      perspective: "published",
      stega: true,
    });
  });
});

describe("sanityFetch", () => {
  const OPTIONS = { query: "*[0]", perspective: "published", stega: false } as const;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  // e2e/shared-content.spec.ts tests the cache itself, where a minute is too long to wait for.
  it("keeps an answer for a minute, and the menus' for 15, not next-sanity's year", async () => {
    read.mockResolvedValue({ data: null });

    await sanityFetch(OPTIONS);
    expect(cacheLife.mock.calls).toEqual([["minutes"]]);

    cacheLife.mockClear();
    await sanityFetchForMenus(OPTIONS);
    expect(cacheLife.mock.calls).toEqual([[{ revalidate: 15 * 60, expire: 60 * 60 }]]);
  });

  // The loaders show something else when a read fails, and that is cached too.
  it("limits what the site shows in place of a failed read the same way", async () => {
    read.mockRejectedValueOnce(new Error("Unauthorized"));
    await expect(sanityFetch(OPTIONS)).rejects.toThrow("Unauthorized");
    expect(cacheLife.mock.calls).toEqual([["minutes"]]);
  });

  it("passes on Sanity's answer, or why there's none, and leaves no timer behind", async () => {
    read.mockResolvedValueOnce({ data: "a page" });
    await expect(sanityFetch(OPTIONS)).resolves.toEqual({ data: "a page" });
    expect(read).toHaveBeenCalledWith(OPTIONS);

    read.mockRejectedValueOnce(new Error("Unauthorized"));
    await expect(sanityFetch(OPTIONS)).rejects.toThrow("Unauthorized");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("fails when no answer has come within the limit", async () => {
    read.mockReturnValueOnce(new Promise(() => {}));
    const settled = vi.fn();
    const reading = sanityFetch(OPTIONS).catch(settled);

    await vi.advanceTimersByTimeAsync(SANITY_TIMEOUT_MS - 1);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await reading;
    expect(settled).toHaveBeenCalledWith(new Error("Sanity didn't answer within 10 seconds"));
  });
});
