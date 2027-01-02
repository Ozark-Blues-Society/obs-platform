// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

// While the blog is hidden (decision 0041), next.config.ts answers its addresses before any page
// does. The pages refuse on their own too, so a host that skipped that rule would still show nothing.
const reads = vi.hoisted(() => ({
  listGatedItems: vi.fn(async () => []),
  getGatedItem: vi.fn(async () => null),
}));
vi.mock("@/sanity/content", () => reads);
vi.mock("next-sanity/image", () => ({ Image: () => null }));
vi.mock("next/headers", () => ({ draftMode: async () => ({ isEnabled: false }) }));
vi.mock("@/components/newsletter/newsletter-box", () => ({ NewsletterBox: () => null }));
vi.mock("@/lib/newsletter/digest", () => ({ loadDigestPosts: vi.fn(), makesDigest: vi.fn() }));
vi.mock("@/lib/auth/user", () => ({ requireUser: vi.fn() }));
vi.mock("@/sanity/content/mailing-address", () => ({ loadMailingAddress: vi.fn() }));

const NOT_FOUND = expect.objectContaining({ digest: "NEXT_HTTP_ERROR_FALLBACK;404" });
const TITLE = "Page not found · Ozark Blues Society";

/** What a page file exports, loaded as a build with this BLOG_SHOWN has it. */
async function load(shown: string) {
  vi.resetModules();
  vi.stubEnv("BLOG_SHOWN", shown);
  return {
    list: await import("./page"),
    post: await import("./[slug]/page"),
    digest: await import("@/app/admin/digest/page"),
  };
}
const searchParams = Promise.resolve({});
const params = Promise.resolve({ slug: "fall-fest-recap" });

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("the blog's pages and the digest made from it", () => {
  it("are not found while the blog is hidden, and read nothing", async () => {
    const { list, post, digest } = await load("");

    expect(() => list.default({ params: Promise.resolve({}), searchParams })).toThrow(NOT_FOUND);
    expect(() => post.default({ params, searchParams })).toThrow(NOT_FOUND);
    expect(() => digest.default({ params: Promise.resolve({}), searchParams })).toThrow(NOT_FOUND);

    const props = { params: Promise.resolve({}), searchParams };
    expect(await list.generateMetadata(props)).toEqual({ title: TITLE });
    expect(await post.generateMetadata({ params, searchParams })).toEqual({ title: TITLE });
    expect(reads.listGatedItems).not.toHaveBeenCalled();
    expect(reads.getGatedItem).not.toHaveBeenCalled();
  });

  it("are there while it's shown", async () => {
    const { list, post, digest } = await load("true");
    const props = { params: Promise.resolve({}), searchParams };

    expect(list.default(props)).toBeTruthy();
    expect(post.default({ params, searchParams })).toBeTruthy();
    expect(digest.default(props)).toBeTruthy();
    expect((await list.generateMetadata(props)).title).not.toBe(TITLE);
    expect(reads.listGatedItems).toHaveBeenCalled();
  });
});
