import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BoardMember } from "@/sanity/content/board";
import { BoardList } from "./board-list";

const listBoardMembers = vi.hoisted(() => vi.fn<() => Promise<BoardMember[]>>());
vi.mock("@/sanity/content/board", () => ({ listBoardMembers }));
// next-sanity's <Image> builds Sanity CDN addresses; here it shows what it was given instead.
vi.mock("next-sanity/image", () => ({
  Image: (props: { alt: string; sizes: string; className?: string }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img alt={props.alt} data-sizes={props.sizes} className={props.className} />
  ),
}));

const PHOTO = { image: { asset: { _ref: "image-Tb9Ew8CXIwaY6R1kjMvI0uRR-600x600-jpg" } } };

describe("BoardList", () => {
  beforeEach(() => listBoardMembers.mockReset());

  it("shows each board member in order, with their photo, role and bio", async () => {
    listBoardMembers.mockResolvedValueOnce([
      {
        id: "president",
        name: "Dee Harmon",
        role: "President",
        bio: "Twelve years at the door table.",
        photo: { ...PHOTO, alt: "Dee Harmon" },
      },
      { id: "treasurer", name: "Ray Ortiz", role: "Treasurer" },
      { id: "member", name: "Al Moss" },
    ]);
    render(await BoardList({ id: "board", heading: "Board of directors" }));

    const section = screen.getByRole("region", { name: "Board of directors" });
    expect(screen.getByRole("heading", { level: 2, name: "Board of directors" })).toHaveAttribute(
      "id",
      "board-heading",
    );
    const people = within(section).getAllByRole("listitem");
    expect(
      people.map((person) => within(person).getByRole("heading", { level: 3 }).textContent),
    ).toEqual(["Dee Harmon", "Ray Ortiz", "Al Moss"]);
    expect(people[0]).toHaveTextContent("Dee HarmonPresidentTwelve years at the door table.");
    expect(within(people[0]).getByRole("img", { name: "Dee Harmon" })).toHaveAttribute(
      "data-sizes",
      "5rem",
    );
    // No photo: the round space stays, empty.
    expect(within(people[1]).queryByRole("img")).not.toBeInTheDocument();
    expect(people[1]).toHaveTextContent("Ray OrtizTreasurer");
    expect(people[2]).toHaveTextContent(/^Al Moss$/);
  });

  it("draws nothing while nobody is on the board", async () => {
    listBoardMembers.mockResolvedValueOnce([]);
    const { container } = render(await BoardList({ id: "board", heading: "Board of directors" }));

    expect(container).toBeEmptyDOMElement();
  });
});
