// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => vi.unstubAllEnvs());

describe("ROLE_DESCRIPTIONS", () => {
  /** The Editor's line on the roles screen, as a build with the blog shown or hidden writes it. */
  async function editorLine(blogShown: string) {
    vi.resetModules();
    vi.stubEnv("BLOG_SHOWN", blogShown);
    return (await import("./roles")).ROLE_DESCRIPTIONS.editor;
  }

  it("names the monthly digest for an editor only while the blog is shown", async () => {
    expect(await editorLine("")).toBe(
      "Edits the website's content and manages members-only files. " +
        "Their Content Studio sign-in is set up separately, in Sanity.",
    );
    expect(await editorLine("true")).toContain("and makes the monthly email digest.");
  });
});
