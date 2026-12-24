import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
// A type only: sanity/site-chrome.ts itself loads Sanity's server-side client.
import type { FooterSettings } from "@/sanity/site-chrome";
import { ContactDetails } from "./contact-details";

const SETTINGS: FooterSettings = {
  about: "A community nonprofit.",
  mailingAddress: "PO Box 0000\nFayetteville, AR 72701",
  email: { text: "info@example.org", href: "mailto:info@example.org" },
  phone: { text: "(479) 555-0100", href: "tel:4795550100" },
  socialLinks: [
    { label: "Facebook", href: "https://facebook.example.org/ozarkblues" },
    { label: "YouTube", href: "https://youtube.example.org/ozarkblues" },
  ],
};

/** Nothing from the Studio, like EMPTY_SITE_CHROME.footer. */
const NONE: FooterSettings = { socialLinks: [] };

const reachTheSociety = () => within(screen.getByRole("region", { name: "Reach the Society" }));

describe("ContactDetails", () => {
  it("gives the Society's email address, phone number and mailing address, and its social pages", () => {
    render(<ContactDetails settings={SETTINGS} />);

    const details = reachTheSociety();
    expect(details.getByRole("link", { name: "info@example.org" })).toHaveAttribute(
      "href",
      "mailto:info@example.org",
    );
    expect(details.getByRole("link", { name: "(479) 555-0100" })).toHaveAttribute(
      "href",
      "tel:4795550100",
    );
    expect(details.getByText(/PO Box 0000/)).toHaveTextContent(
      "PO Box 0000 Fayetteville, AR 72701",
    );
    expect(screen.getAllByRole("term").map((term) => term.textContent)).toEqual([
      "Email",
      "Phone",
      "Mailing address",
    ]);

    const social = within(screen.getByRole("region", { name: "Follow the Society" }));
    expect(social.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
      "https://facebook.example.org/ozarkblues",
      "https://youtube.example.org/ozarkblues",
    ]);
    expect(screen.queryByText("Placeholder")).not.toBeInTheDocument();
  });

  it("shows only the details that are filled in", () => {
    render(<ContactDetails settings={{ socialLinks: [], email: SETTINGS.email }} />);

    expect(screen.getAllByRole("term").map((term) => term.textContent)).toEqual(["Email"]);
    expect(screen.queryByText("Placeholder")).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Follow the Society" })).not.toBeInTheDocument();
  });

  it("holds the details' place with a marked placeholder until one of them is filled in", () => {
    render(<ContactDetails settings={NONE} />);

    const details = reachTheSociety();
    expect(details.getByText("Placeholder")).toBeInTheDocument();
    expect(
      details.getByText(/email address, phone number and mailing address appear here/),
    ).toBeInTheDocument();
    expect(details.queryByRole("term")).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Follow the Society" })).not.toBeInTheDocument();
  });

  it("points to the pages that answer common questions", () => {
    render(<ContactDetails settings={NONE} />);

    const answers = within(screen.getByRole("region", { name: "Answers on this site" }));
    expect(
      answers.getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")]),
    ).toEqual([
      ["Membership", "/join"],
      ["My Account", "/account"],
      ["Events", "/events"],
      ["Sponsors", "/sponsors"],
      ["Donate", "/donate"],
    ]);
  });
});
