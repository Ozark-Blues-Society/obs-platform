import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { benefitsByLevel } from "@/lib/join/benefits";
import { zeffyForm } from "@/lib/join/zeffy-form";
import { LevelCards, SponsorCard } from "./level-cards";

const FORM = {
  url: "https://www.zeffy.com/en-US/ticketing/become-a-member",
  embedUrl: "https://www.zeffy.com/embed/ticketing/become-a-member",
};
const BENEFITS = benefitsByLevel([
  {
    key: "classifieds",
    text: "Post in the classifieds",
    levels: ["individual", "artist", "sponsor"],
  },
  { key: "listing", text: "Listing in the public Artist Directory", levels: ["artist"] },
  { key: "spotlight", text: "Sponsor Spotlight highlight", levels: ["sponsor"] },
]);
/** The sponsors' own form (decision 0026), as Site settings gives it. */
const SPONSOR_FORM = zeffyForm("https://www.zeffy.com/en-US/ticketing/become-a-sponsor")!;

/** The card of one level on the membership form, found by its heading. */
function card(title: string) {
  const heading = screen.getByRole("heading", { level: 3, name: title });
  return within(heading.closest("li")!);
}

describe("LevelCards", () => {
  it("offers Individual and Artist, with each one's price, who it's for and its benefits", () => {
    render(<LevelCards benefits={BENEFITS} form={FORM} />);
    // Two levels to choose from (decision 0041).
    expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual([
      "Individual",
      "Artist",
    ]);
    const benefits = (title: string) => within(card(title).getByRole("list"));
    expect(card("Individual").getByText("$30")).toBeInTheDocument();
    expect(card("Individual").getByText("Fans and individual musicians")).toBeInTheDocument();
    expect(benefits("Individual").getByRole("listitem")).toHaveTextContent(
      "Post in the classifieds",
    );
    expect(card("Artist").getByText("$50")).toBeInTheDocument();
    expect(card("Artist").getByText("Bands and working artists")).toBeInTheDocument();
    expect(card("Artist").getByText("Everything in Individual, plus:")).toBeInTheDocument();
    expect(benefits("Artist").getByRole("listitem")).toHaveTextContent(
      "Listing in the public Artist Directory",
    );
  });

  it("links every Join to the Zeffy form, says it opens Zeffy and names the option to choose", () => {
    render(<LevelCards benefits={BENEFITS} form={FORM} />);
    // The membership form's rates are named like the levels, without prices (decision 0026).
    for (const title of ["Individual", "Artist"]) {
      const join = card(title).getByRole("link", { name: `Join as ${title} (opens Zeffy)` });
      expect(join).toHaveAttribute("href", FORM.url);
      // A plain link in the same tab: Zeffy's form brings the payer back to /join/thanks.
      expect(join).not.toHaveAttribute("target");
      expect(card(title).getByText(`On Zeffy’s form, choose ${title}.`)).toBeInTheDocument();
    }
    expect(screen.getAllByRole("link")).toHaveLength(2);
    expect(screen.getByText(/It opens the Society’s form on Zeffy/)).toHaveTextContent(
      "Choose the option the card names, and pay.",
    );
    expect(screen.queryByText("Placeholder")).toBeNull();
  });

  it.each([
    { state: "with the form", props: { form: FORM } },
    { state: "until the form's address is set", props: {} },
    { state: "while the settings couldn't be loaded", props: { unavailable: true } },
  ])("says how old members have to be, above the cards, $state", ({ props }) => {
    render(<LevelCards benefits={BENEFITS} {...props} />);
    // Decision 0041's rule, as in the privacy policy and the terms (legal-pages.test.tsx).
    const rule = screen.getByText(
      "Members must be 13 or over, and members under 18 need a parent’s or guardian’s permission.",
    );
    expect(rule.nextElementSibling).toBe(
      screen.getByRole("heading", { level: 3, name: "Individual" }).closest("ul"),
    );
  });

  it("tells Artists, and nobody else, that their listing is public, before the Join button", () => {
    render(<LevelCards benefits={BENEFITS} form={FORM} />);
    const note = card("Artist").getByText(
      "The Artist Directory is public: anyone can see your listing, with the contact details you put in it. Zeffy’s form asks whether you want one, and you can change your mind on My Account.",
    );
    const join = card("Artist").getByRole("link");
    expect(note.compareDocumentPosition(join)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(card("Individual").queryByText(/Artist Directory/)).toBeNull();
  });

  it("shows a marked placeholder instead of the Join buttons until the form's address is set", () => {
    render(<LevelCards benefits={BENEFITS} />);
    expect(screen.getAllByText("Placeholder")).toHaveLength(1);
    expect(screen.getByText(/Online joining opens soon/)).toBeInTheDocument();
    expect(screen.queryAllByRole("link")).toEqual([]);
    // The levels and their benefits still show.
    expect(card("Artist").getByText("$50")).toBeInTheDocument();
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

describe("SponsorCard", () => {
  it("links to the sponsors' own form, where they choose a tier", () => {
    render(<SponsorCard benefits={BENEFITS} form={SPONSOR_FORM} />);
    expect(screen.getByRole("heading", { level: 3 })).toHaveTextContent("Sponsor");
    expect(screen.getByText("$500")).toBeInTheDocument();
    // Not the Artist Directory listing, which only Artist members get, nor the note about it.
    expect(screen.queryByText(/Artist Directory/)).toBeNull();
    expect(screen.getByText("Everything in Individual, plus:")).toBeInTheDocument();
    expect(screen.getByRole("listitem")).toHaveTextContent("Sponsor Spotlight highlight");
    const join = screen.getByRole("link", { name: "Join as Sponsor (opens Zeffy)" });
    expect(join).toHaveAttribute("href", SPONSOR_FORM.url);
    expect(join).not.toHaveAttribute("target");
    expect(screen.getByText("On Zeffy’s sponsor form, choose your tier.")).toBeInTheDocument();
    expect(screen.queryByText("Placeholder")).toBeNull();
  });

  it("shows a marked placeholder until the sponsor form's address is set", () => {
    render(<SponsorCard benefits={BENEFITS} />);
    expect(screen.getByText("Placeholder")).toBeInTheDocument();
    expect(screen.getByText(/^Sponsor sign-up opens soon\./)).toHaveTextContent(
      "The Join button appears here once the Society’s sponsor form on Zeffy is ready.",
    );
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("has neither the button nor the placeholder while the settings couldn't be loaded", () => {
    render(<SponsorCard benefits={benefitsByLevel([])} unavailable />);
    expect(screen.getByText("$500")).toBeInTheDocument();
    expect(screen.queryByText("Placeholder")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
  });
});
