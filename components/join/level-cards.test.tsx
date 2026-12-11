import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { benefitsByLevel } from "@/lib/join/benefits";
import { LevelCards } from "./level-cards";

const FORM = {
  url: "https://www.zeffy.com/en-US/ticketing/become-a-member",
  embedUrl: "https://www.zeffy.com/embed/ticketing/become-a-member",
};
const BENEFITS = benefitsByLevel([
  {
    key: "classifieds",
    text: "Post in the classifieds",
    levels: ["individual", "band", "business", "sponsor"],
  },
  {
    key: "contacts",
    text: "Venue directory: booking contacts",
    levels: ["band", "business", "sponsor"],
  },
  { key: "spotlight", text: "Sponsor Spotlight highlight", levels: ["sponsor"] },
]);

/** The card of one level, found by its heading. */
function card(title: string) {
  const heading = screen.getByRole("heading", { level: 3, name: title });
  return within(heading.closest("li")!);
}

describe("LevelCards", () => {
  it("shows each level's price, who it's for and its benefits, building on the level before", () => {
    render(<LevelCards benefits={BENEFITS} form={FORM} />);
    expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual([
      "Individual",
      "Band",
      "Business",
      "Sponsor",
    ]);
    expect(card("Individual").getByText("$30")).toBeInTheDocument();
    expect(card("Individual").getByText("Fans and individual musicians")).toBeInTheDocument();
    expect(card("Individual").getByRole("listitem")).toHaveTextContent("Post in the classifieds");
    expect(card("Band").getByText("Everything in Individual, plus:")).toBeInTheDocument();
    expect(card("Band").getByRole("listitem")).toHaveTextContent(
      "Venue directory: booking contacts",
    );
    // Nothing new: no "plus", no list.
    expect(card("Business").getByText("Everything in Band")).toBeInTheDocument();
    expect(card("Business").queryByRole("list")).toBeNull();
    expect(card("Sponsor").getByText("$500")).toBeInTheDocument();
    expect(card("Sponsor").getByText("Everything in Business, plus:")).toBeInTheDocument();
  });

  it("links every Join to the Zeffy form, says it opens Zeffy and names the option to choose", () => {
    render(<LevelCards benefits={BENEFITS} form={FORM} />);
    for (const title of ["Individual", "Band", "Business", "Sponsor"]) {
      const join = card(title).getByRole("link", { name: `Join as ${title} (opens Zeffy)` });
      expect(join).toHaveAttribute("href", FORM.url);
      // A plain link in the same tab: Zeffy's form brings the payer back to /join/thanks.
      expect(join).not.toHaveAttribute("target");
      expect(card(title).getByText(`On Zeffy’s form, choose ${title}.`)).toBeInTheDocument();
    }
    expect(screen.getByText(/It opens the Society’s membership form on Zeffy/)).toBeInTheDocument();
    expect(screen.queryByText("Placeholder")).toBeNull();
  });

  it("shows a marked placeholder instead of the Join buttons until the form's address is set", () => {
    render(<LevelCards benefits={BENEFITS} />);
    expect(screen.getByText("Placeholder")).toBeInTheDocument();
    expect(screen.getByText(/Online joining opens soon/)).toBeInTheDocument();
    expect(screen.queryAllByRole("link")).toEqual([]);
    // The levels and their benefits still show.
    expect(card("Band").getByText("$50")).toBeInTheDocument();
  });

  it("says when the benefits and the form couldn't be loaded", () => {
    render(<LevelCards benefits={benefitsByLevel([])} unavailable />);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "The benefits and the Join buttons can’t be shown right now.",
    );
    expect(screen.queryByText("Placeholder")).toBeNull();
    expect(screen.queryAllByRole("link")).toEqual([]);
  });
});
