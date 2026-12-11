import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { benefitsByLevel } from "@/lib/join/benefits";
import { zeffyForm } from "@/lib/join/zeffy-form";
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
/** The sponsors' own form (decision 0026), as Site settings gives it. */
const SPONSOR_FORM = zeffyForm("https://www.zeffy.com/en-US/ticketing/become-a-sponsor")!;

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

  it("links every Join to its Zeffy form, says it opens Zeffy and names the option to choose", () => {
    render(<LevelCards benefits={BENEFITS} form={FORM} sponsorForm={SPONSOR_FORM} />);
    // The membership form's rates are named like the levels, without prices (decision 0026).
    for (const title of ["Individual", "Band", "Business"]) {
      const join = card(title).getByRole("link", { name: `Join as ${title} (opens Zeffy)` });
      expect(join).toHaveAttribute("href", FORM.url);
      // A plain link in the same tab: Zeffy's form brings the payer back to /join/thanks.
      expect(join).not.toHaveAttribute("target");
      expect(card(title).getByText(`On Zeffy’s form, choose ${title}.`)).toBeInTheDocument();
    }
    // Sponsors have a campaign of their own, a rate for each sponsor tier.
    const sponsor = card("Sponsor").getByRole("link", { name: "Join as Sponsor (opens Zeffy)" });
    expect(sponsor).toHaveAttribute("href", SPONSOR_FORM.url);
    expect(sponsor).not.toHaveAttribute("target");
    expect(
      card("Sponsor").getByText("On Zeffy’s sponsor form, choose your tier."),
    ).toBeInTheDocument();
    expect(screen.getByText(/It opens the Society’s form on Zeffy/)).toHaveTextContent(
      "Choose the option the card names, and pay.",
    );
    expect(screen.queryByText("Placeholder")).toBeNull();
  });

  it("shows a marked placeholder on the Sponsor card until the sponsor form's address is set", () => {
    render(<LevelCards benefits={BENEFITS} form={FORM} />);
    expect(screen.getAllByText("Placeholder")).toHaveLength(1);
    expect(card("Sponsor").getByText("Placeholder")).toBeInTheDocument();
    expect(card("Sponsor").getByText(/^Sponsor sign-up opens soon\./)).toHaveTextContent(
      "The Join button appears here once the Society’s sponsor form on Zeffy is ready.",
    );
    expect(card("Sponsor").queryByRole("link")).toBeNull();
    expect(screen.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
      FORM.url,
      FORM.url,
      FORM.url,
    ]);
  });

  it("shows a marked placeholder instead of the Join buttons until the form's address is set", () => {
    render(<LevelCards benefits={BENEFITS} />);
    expect(screen.getAllByText("Placeholder")).toHaveLength(2);
    expect(screen.getByText(/Online joining opens soon/)).toBeInTheDocument();
    expect(card("Sponsor").getByText(/^Sponsor sign-up opens soon/)).toBeInTheDocument();
    expect(screen.queryAllByRole("link")).toEqual([]);
    // The levels and their benefits still show.
    expect(card("Band").getByText("$50")).toBeInTheDocument();
  });

  it("links the Sponsor card to the sponsor form even while the membership form has no address", () => {
    render(<LevelCards benefits={BENEFITS} sponsorForm={SPONSOR_FORM} />);
    expect(screen.getAllByText("Placeholder")).toHaveLength(1);
    expect(screen.getByText(/Online joining opens soon/)).toBeInTheDocument();
    expect(screen.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
      SPONSOR_FORM.url,
    ]);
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
