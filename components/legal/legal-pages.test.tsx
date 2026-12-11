import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import PrivacyPage from "@/app/(site)/privacy/page";
import TermsPage from "@/app/(site)/terms/page";

// Both pages are template text until the Society approves them (backlog P-7, decision 0027), and
// approving legal text is Parker's decision (docs/HUMAN_GATES.md). Until then they must say so.
describe.each([
  { name: "Privacy policy", Page: PrivacyPage },
  { name: "Terms of use", Page: TermsPage },
])("$name", ({ name, Page }) => {
  it("says it's template text for the Society to review, before any of the text", () => {
    const { container } = render(<Page />);

    expect(screen.getByRole("heading", { level: 1, name })).toBeInTheDocument();
    const notice = screen.getByText("For client review");
    expect(notice.parentElement).toHaveTextContent(
      "This is template text. The Ozark Blues Society hasn’t reviewed or approved it yet, and it isn’t legal advice.",
    );
    const firstSection = screen.getAllByRole("heading", { level: 2 })[0];
    expect(
      notice.compareDocumentPosition(firstSection) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    // The site layout supplies the <main> landmark, so the page has none.
    expect(container.querySelector("main")).toBeNull();
  });

  it("marks the details the Society still has to decide, the date first", () => {
    const { container } = render(<Page />);

    const marks = [...container.querySelectorAll("mark")].map((mark) => mark.textContent);
    expect(marks.length).toBeGreaterThan(2);
    expect(marks[0]).toMatch(/^\[the date the Society approves (this policy|these terms)\]$/);
    expect(marks.every((mark) => /^\[.+\]$/.test(mark ?? ""))).toBe(true);
    expect(marks).toContain("[The Society’s legal name and nonprofit status]");
  });

  it("sends questions to the contact page", () => {
    render(<Page />);

    const questions = screen.getByRole("heading", { level: 2, name: "Questions" });
    const paragraph = questions.nextElementSibling as HTMLElement;
    expect(within(paragraph).getByRole("link", { name: "contact page" })).toHaveAttribute(
      "href",
      "/contact",
    );
  });
});

describe("Terms of use", () => {
  it("leaves the refund policy to the Society (refund wording is Parker's to approve)", () => {
    render(<TermsPage />);

    expect(screen.getByText(/^Refunds:/)).toHaveTextContent(
      "Refunds: [the Society’s refund policy for dues, tickets and donations]",
    );
  });
});
