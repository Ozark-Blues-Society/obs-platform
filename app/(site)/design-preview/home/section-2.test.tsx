import { render, screen, within } from "@testing-library/react";
import type { ComponentType } from "react";
import { describe, expect, it } from "vitest";
import { PREVIEW_PAGES, UPCOMING_EVENTS } from "../sample-content";
import OptionAPreview from "./option-a/page";
import OptionBPreview from "./option-b/page";
import OptionCPreview from "./option-c/page";
import HomeApprovedPreview from "./page";
import { SECTION_2_OPTIONS, type Section2Option } from "./section-2-options";

// Decision 0024 §3: the options for the home page's section 2, each on its own home preview, with
// a switch between them in the preview bar.
const PAGES: [Section2Option, ComponentType][] = [
  ["approved", HomeApprovedPreview],
  ["a", OptionAPreview],
  ["b", OptionBPreview],
  ["c", OptionCPreview],
];

describe.each(PAGES)("the home preview with section 2 %s", (option, Page) => {
  it("has one level-1 heading and no main landmark (the site layout has it)", () => {
    render(<Page />);

    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.queryByRole("main")).not.toBeInTheDocument();
  });

  it("offers every option in the preview bar and marks its own", () => {
    render(<Page />);
    const bar = screen.getByRole("navigation", { name: "Design preview" });
    const options = within(bar).getByRole("list", { name: "Section 2, under the hero:" });
    const links = within(options).getAllByRole("link");

    expect(links.map((link) => [link.textContent, link.getAttribute("href")])).toEqual(
      Object.values(SECTION_2_OPTIONS).map(({ label, href }) => [label, href]),
    );
    expect(within(options).getByRole("link", { current: "page" })).toHaveTextContent(
      SECTION_2_OPTIONS[option].label,
    );
    // The Home link is the page itself only on the approved design; on an option, it marks the
    // section of the package the page is in.
    expect(within(bar).getByRole("link", { name: "Home" })).toHaveAttribute(
      "aria-current",
      option === "approved" ? "page" : "true",
    );
  });

  it("shows the sample events, and no venue for the members-only one", () => {
    render(<Page />);
    const section = screen.getByRole("region", { name: "Upcoming events" });

    expect(
      within(section)
        .getAllByRole("heading", { level: 3 })
        .map((h) => h.textContent),
    ).toEqual(UPCOMING_EVENTS.map((event) => event.title));
    const social = within(section).getByRole("link", { name: "Members’ Holiday Social" });
    const event = social.closest("article")!;
    expect(within(event).getByText("Members only")).toBeInTheDocument();
    expect(within(event).queryByText(/Hall|Tap|Works/)).not.toBeInTheDocument();
  });
});

it("the options live under the home preview, and only the approved design is at its address", () => {
  expect(SECTION_2_OPTIONS.approved.href).toBe(PREVIEW_PAGES.home.href);
  for (const option of ["a", "b", "c"] as const) {
    expect(SECTION_2_OPTIONS[option].href).toBe(`${PREVIEW_PAGES.home.href}/option-${option}`);
  }
});
