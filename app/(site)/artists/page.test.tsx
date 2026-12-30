import { prerender } from "react-dom/static";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DirectoryArtist } from "@/lib/artists/directory-state";
import ArtistsPage from "./page";

const mocks = vi.hoisted(() => ({ listArtists: vi.fn<() => Promise<DirectoryArtist[]>>() }));
vi.mock("@/lib/artists/directory", () => mocks);

const artist = (id: string, actName: string): DirectoryArtist => ({
  id,
  actName,
  photo: null,
  contactEmail: "act@example.com",
  contactPhone: null,
  website: null,
  socialLinks: [],
});

/** The page once its listings are in, as the server sends it. */
async function page(): Promise<HTMLElement> {
  const { prelude } = await prerender(<ArtistsPage />);
  const container = document.createElement("div");
  container.innerHTML = await new Response(prelude).text();
  return container;
}
const headings = (container: HTMLElement) =>
  [...container.querySelectorAll("h1, h2")].map((heading) => heading.textContent);

beforeEach(() => {
  mocks.listArtists.mockReset();
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  return () => error.mockRestore();
});

describe("the Artist Directory page", () => {
  it("lists the acts in the order it gets them", async () => {
    mocks.listArtists.mockResolvedValue([artist("1", "Night Owls"), artist("2", "Zydeco Two")]);
    const container = await page();
    expect(headings(container)).toEqual(["Artist Directory", "Night Owls", "Zydeco Two"]);
    expect(container.querySelector('a[href="/account"]')).toHaveTextContent("My Account");
  });

  it("says when there are none yet", async () => {
    mocks.listArtists.mockResolvedValue([]);
    const container = await page();
    expect(headings(container)).toEqual(["Artist Directory"]);
    expect(container).toHaveTextContent("No artists are listed yet. Check back soon.");
    expect(container.querySelector("ul")).toBeNull();
  });

  it("says when they can't be shown, and never that there are none", async () => {
    mocks.listArtists.mockRejectedValue(new Error("connection failure"));
    const container = await page();
    expect(container.querySelector('[role="alert"]')).toHaveTextContent(
      "The artists can’t be shown right now. Please try again in a few minutes.",
    );
    expect(container).not.toHaveTextContent("No artists are listed yet");
  });
});
