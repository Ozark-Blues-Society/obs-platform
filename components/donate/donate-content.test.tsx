import { render, screen, within } from "@testing-library/react";
import type { PortableTextBlock } from "next-sanity";
import { describe, expect, it, vi } from "vitest";
import { DonateContent } from "./donate-content";

// RichText can draw photos, which the impact copy never has; next-sanity's <Image> can't load in
// Vitest.
vi.mock("next-sanity/image", () => ({ Image: () => null }));

const FORM = {
  url: "https://www.zeffy.com/en-US/donation-form/give-to-the-blues",
  embedUrl: "https://www.zeffy.com/embed/donation-form/give-to-the-blues",
};

/** A paragraph, then a bulleted item with a bold amount and a link. */
const IMPACT = [
  {
    _type: "block",
    _key: "d1",
    style: "normal",
    markDefs: [],
    children: [{ _type: "span", _key: "s1", text: "Every gift stays in the Ozarks.", marks: [] }],
  },
  {
    _type: "block",
    _key: "d2",
    style: "normal",
    listItem: "bullet",
    level: 1,
    markDefs: [{ _type: "link", _key: "l1", href: "/events" }],
    children: [
      { _type: "span", _key: "s1", text: "$100", marks: ["strong"] },
      { _type: "span", _key: "s2", text: " covers a month of ", marks: [] },
      { _type: "span", _key: "s3", text: "free jams", marks: ["l1"] },
    ],
  },
] as PortableTextBlock[];

function section(name: string) {
  return within(screen.getByRole("region", { name }));
}

describe("DonateContent", () => {
  it("shows the editors' impact copy beside the Society's donation form on Zeffy", () => {
    render(<DonateContent impact={IMPACT} form={FORM} />);

    const impact = section("Where it goes");
    expect(impact.getByRole("heading", { level: 2, name: "Where it goes" })).toBeInTheDocument();
    expect(impact.getByText("Every gift stays in the Ozarks.")).toBeInTheDocument();
    const item = impact.getByRole("listitem");
    expect(item).toHaveTextContent("$100 covers a month of free jams");
    expect(within(item).getByText("$100").tagName).toBe("STRONG");
    expect(within(item).getByRole("link", { name: "free jams" })).toHaveAttribute(
      "href",
      "/events",
    );

    const form = section("Donation form");
    // The frame's address is built from the form's parts, never the editor's text.
    const frame = form.getByTitle("Donation form on Zeffy");
    expect(frame.tagName).toBe("IFRAME");
    expect(frame).toHaveAttribute("src", FORM.embedUrl);
    expect(frame).toHaveAttribute("allow", "payment");
    expect(frame).toHaveAttribute("loading", "lazy");
    expect(form.getByRole("link", { name: "open the donation form on Zeffy" })).toHaveAttribute(
      "href",
      FORM.url,
    );
    expect(screen.queryByText("Placeholder")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("marks the example impact copy and the missing form as placeholders", () => {
    render(<DonateContent impact={[]} />);

    const impact = section("Where it goes");
    expect(impact.getByText("Placeholder")).toBeInTheDocument();
    expect(
      impact.getByText("Example words, until the Society writes its own:"),
    ).toBeInTheDocument();
    expect(impact.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "$25 buys a harmonica for a student in Blues in the Schools",
      "$100 covers a month of free community jams",
      "$500 funds a youth scholarship to a blues camp",
    ]);

    const form = section("Donation form");
    expect(form.getByText("Placeholder")).toBeInTheDocument();
    expect(form.getByText(/^Online giving opens soon\./)).toBeInTheDocument();
    expect(document.querySelector("iframe")).toBeNull();
    expect(form.queryByRole("link")).not.toBeInTheDocument();
  });

  it("shows the editors' impact copy, with the form's placeholder until its address is set", () => {
    render(<DonateContent impact={IMPACT} />);
    expect(section("Where it goes").queryByText("Placeholder")).not.toBeInTheDocument();
    expect(section("Donation form").getByText("Placeholder")).toBeInTheDocument();
  });

  it("embeds the form beside the impact placeholder until the words are written", () => {
    render(<DonateContent impact={[]} form={FORM} />);
    expect(section("Where it goes").getByText("Placeholder")).toBeInTheDocument();
    expect(section("Donation form").getByTitle("Donation form on Zeffy")).toBeInTheDocument();
    expect(section("Donation form").queryByText("Placeholder")).not.toBeInTheDocument();
  });

  it("says the form can't be shown right now when Site settings couldn't be loaded", () => {
    render(<DonateContent impact={[]} unavailable />);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "The donation form can’t be shown right now. Please try again in a few minutes.",
    );
    // Neither example words nor a placeholder that would claim the form isn't ready.
    expect(screen.queryByText("Placeholder")).not.toBeInTheDocument();
    expect(screen.queryByRole("region")).not.toBeInTheDocument();
  });
});
