import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import PrivacyPage from "@/app/(site)/privacy/page";
import TermsPage from "@/app/(site)/terms/page";

// The Society's email address comes from Site settings, on the server (society-email.test.tsx).
vi.mock("@/components/legal/society-email", () => ({
  SocietyEmail: () => <a href="mailto:from-site-settings@example.org">the Society&rsquo;s email</a>,
}));

/** The text under a heading, up to the next heading. */
function section(name: string): string {
  const text: string[] = [];
  let part = screen.getByRole("heading", { level: 2, name }).nextElementSibling;
  while (part && part.tagName !== "H2") {
    text.push(part.textContent ?? "");
    part = part.nextElementSibling;
  }
  return text.join(" ");
}

const marksIn = (container: HTMLElement) => [...container.querySelectorAll("mark")];

// The wording is the Society's (decisions 0029, 0033, 0034, 0041, 0043 and 0044), and any change to
// it is Parker's decision (docs/HUMAN_GATES.md): a test that fails here after a wording change needs
// one first.
describe.each([
  { name: "Privacy policy", Page: PrivacyPage },
  { name: "Terms of use", Page: TermsPage },
])("$name", ({ name, Page }) => {
  it("says when it was last updated and gives the Society's legal name, before its sections", () => {
    const { container } = render(<Page />);

    expect(screen.getByRole("heading", { level: 1, name })).toBeInTheDocument();
    const updated = screen.getByText(/^Last updated: [A-Z][a-z]+ \d{1,2}, 20\d{2}$/);
    const intro = updated.nextElementSibling;
    expect(intro).toHaveTextContent(
      "Ozark Blues Society of Northwest Arkansas Inc. (“the Society”",
    );
    expect(intro?.nextElementSibling?.tagName).toBe("H2");
    // The site layout supplies the <main> landmark, so the page has none.
    expect(container.querySelector("main")).toBeNull();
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

describe("Privacy policy", () => {
  it("has the Society's answers, with nothing left to review", () => {
    const { container } = render(<PrivacyPage />);

    expect(marksIn(container)).toEqual([]);
    expect(container).not.toHaveTextContent(/client review|template text|\[|\]/i);
    expect(section("Who sees it")).toContain(
      "Most of these services store data in the United States.",
    );
    // Decisions 0029 and 0033, with decision 0044's "photos" and its last sentence.
    expect(section("How long we keep it")).toBe(
      "Payment records follow the retention policy of Zeffy, which processes payments through Stripe. The Society keeps its own records for at most 5 years after a membership ends. A classifieds listing is deleted, with its photos, 30 days after it expires. An Artist Directory listing leaves the directory when your membership ends or you opt out, and we delete it with the rest of your records.",
    );
    // Decision 0041's rule, in place of decision 0029's, point 5.
    expect(section("Age")).toBe(
      "Members must be 13 or over, and members under 18 need a parent’s or guardian’s permission.",
    );
    expect(section("Changes to this policy")).toContain(
      "The Society may update this policy for any reason at any time, but isn’t obliged to.",
    );
  });

  it("says which classifieds are public, and that only members see Member Connect", () => {
    render(<PrivacyPage />);

    // Decision 0043's sentences, word for word, before what decision 0029 settled.
    expect(screen.getByText("Classifieds.").closest("li")?.textContent).toBe(
      "Classifieds. Listings in Musicians Wanted / Available and Gear are public, and only members with an active membership see those in Member Connect. A listing shows its title, description, price, photos and category, your first name and last initial, and the date. If you ask to be contacted by phone, your phone number is shown with the listing. Your email address is never shown. When someone writes to you through a listing, their name, email address and message are emailed to you so you can reply; the website keeps no copy of the message.",
    );
  });

  it("says what an Artist's public listing shows, where and until when, after the classifieds", () => {
    render(<PrivacyPage />);

    // Decision 0044's item, word for word.
    const item = screen.getByText("Artist Directory.").closest("li");
    expect(item?.textContent).toBe(
      "Artist Directory. If you’re an Artist member, you can fill in a public listing: your act’s name, a photo, your website and social links, and an email address or phone number if you want them shown. Anyone can see it, and search engines can find it. It shows only while your membership is active, and you can opt out, or back in, on My Account. While it shows, its photo is also on the Events page, beside the gigs you send in. If you’re under 18, you need a parent’s or guardian’s permission to publish your contact details.",
    );
    expect(item?.previousElementSibling).toBe(screen.getByText("Classifieds.").closest("li"));
    expect(
      screen.getByText("To run the classifieds, the Artist Directory and the events calendar."),
    ).toBeInTheDocument();
  });

  it("ends the payments with what PayPal gives the Society, and that none of it comes here", () => {
    render(<PrivacyPage />);

    // Decision 0044's two sentences, word for word, after Zeffy's.
    expect(screen.getByText("Payments.").closest("li")?.textContent).toMatch(
      /, in Zeffy too\. If you give through PayPal instead, PayPal takes your gift under its own privacy policy and gives the Society your name, your email address and the amount\. None of it reaches this website\.$/,
    );
  });

  it("ends the gigs members send with what it keeps about venue directors", () => {
    render(<PrivacyPage />);

    // Decision 0034's sentence, word for word, at the end of the gigs item.
    expect(screen.getByText("Gigs members send.").closest("li")?.textContent).toBe(
      "Gigs members send. The gig’s details and photo, and your name, go to the Society’s editors, who review the gig before it appears on the calendar. If you’re a venue director, the website keeps a record of which venue is yours, and the editors see that an event there came from its director.",
    );
  });

  it("takes requests about someone's information at the email address from Site settings", () => {
    const { container } = render(<PrivacyPage />);

    expect(section("Your choices")).toContain(
      "to delete your account, by email to the Society’s email. The Society has 90 days to comply.",
    );
    // The page has no email address of its own: the only one is Site settings'.
    expect(
      [...container.querySelectorAll('a[href^="mailto:"]')].map((link) =>
        link.getAttribute("href"),
      ),
    ).toEqual(["mailto:from-site-settings@example.org"]);
    expect(container).not.toHaveTextContent("@");
  });
});

describe("Terms of use", () => {
  it("marks the refunds and No guarantees for the Society's lawyer, and nothing else", () => {
    const { container } = render(<TermsPage />);

    const mark = "[For client review: the Society’s lawyer still has to check this]";
    expect(marksIn(container).map((found) => found.textContent)).toEqual([mark, mark]);
    expect(marksIn(container)[0].parentElement).toHaveTextContent(
      `There are no refunds: all purchases are considered donations to the Society. ${mark}`,
    );
    expect(section("No guarantees")).toMatch(
      /As far as the law allows, the Society isn’t responsible .+ \[For client review: .+\]$/,
    );
    expect(container.textContent?.match(/client review|template text|\[/gi)).toHaveLength(4);
  });

  it("opens the membership rules with the age rule, in the privacy policy's words", () => {
    render(<TermsPage />);

    const [first, second] = within(
      screen.getByRole("heading", { level: 2, name: "Membership" })
        .nextElementSibling as HTMLElement,
    ).getAllByRole("listitem");
    expect(first.textContent).toBe(
      "Members must be 13 or over, and members under 18 need a parent’s or guardian’s permission.",
    );
    expect(second).toHaveTextContent(/^A membership lasts a year\./);
  });

  it("says that Artists can have a public listing, and that the Society may hide it", () => {
    render(<TermsPage />);

    // Decision 0044's item, word for word, in the section it names.
    const posts = screen.getByRole("heading", { level: 2, name: "Gigs and other things you post" });
    expect(
      within(posts.nextElementSibling as HTMLElement).getByText(
        "Artist members can have a listing in the public Artist Directory. The Society may hide any listing, and doesn’t have to say why.",
      ),
    ).toBeInTheDocument();
  });

  it("has the Society's other answers: the classifieds rules, reuse and the law", () => {
    render(<TermsPage />);

    // Decision 0043's sentences, word for word, first in the section.
    expect(section("The classifieds")).toMatch(
      /^Anyone can read the classifieds, except Member Connect, which is for members with an active membership\. Members with an active membership can post listings in every category\.A moderator/,
    );
    expect(section("The classifieds")).toContain(
      "Don’t list anything illegal, hateful, adult or misleading, and don’t list weapons or animals.",
    );
    expect(section("Gigs and other things you post")).toContain(
      "You allow the Society to show it on this website, in its newsletter and on its social media.",
    );
    expect(section("The law that applies")).toBe(
      "These terms are governed by the laws of the State of Arkansas and by applicable federal law.",
    );
  });
});
