import { render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import RootNotFound, { metadata as rootMetadata } from "@/app/not-found";
import SiteNotFound, { metadata as siteMetadata } from "@/app/(site)/not-found";
import AdminNotFound from "@/app/admin/not-found";
import { NOT_FOUND_TITLE, NotFoundContent } from "./not-found-content";

// The site's layout reads the session and Sanity on the server; here it only marks where it is.
vi.mock("@/app/(site)/layout", () => ({
  default: ({ children }: { children: ReactNode }) => (
    <div data-testid="site-layout">{children}</div>
  ),
}));

afterEach(() => vi.unstubAllEnvs());

describe("NotFoundContent", () => {
  it("says the page wasn't found and offers the main places to go instead", () => {
    render(<NotFoundContent />);

    expect(screen.getByRole("heading", { level: 1, name: "Page not found" })).toBeInTheDocument();
    expect(screen.getByText("This page could not be found.")).toBeInTheDocument();
    expect(places()).toEqual(["/", "/events", "/join", "/contact"]);
    // The site layout supplies the <main> landmark.
    expect(screen.queryByRole("main")).not.toBeInTheDocument();
  });

  it("offers the blog too while it's shown", () => {
    vi.stubEnv("BLOG_SHOWN", "true");
    render(<NotFoundContent />);
    expect(places()).toEqual(["/", "/events", "/blog", "/join", "/contact"]);
  });

  const places = () =>
    within(screen.getByRole("list"))
      .getAllByRole("link")
      .map((link) => link.getAttribute("href"));
});

describe("the 404 pages", () => {
  it("say in the browser tab that the page wasn't found", () => {
    expect(NOT_FOUND_TITLE).toBe("Page not found · Ozark Blues Society");
    expect(rootMetadata.title).toBe(NOT_FOUND_TITLE);
    expect(siteMetadata.title).toBe(NOT_FOUND_TITLE);
  });

  it("show the words inside the site's layout: the group's 404 is in it already", () => {
    render(<SiteNotFound />);

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Page not found");
    expect(screen.queryByTestId("site-layout")).not.toBeInTheDocument();
  });

  it("and the root one, for addresses no route answers, puts itself in it", () => {
    render(<RootNotFound />);

    expect(
      within(screen.getByTestId("site-layout")).getByRole("heading", { level: 1 }),
    ).toHaveTextContent("Page not found");
  });

  it("but the admin screens' one stays in the admin layout, with a way back to the member list", () => {
    render(<AdminNotFound />);

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Page not found");
    expect(screen.getByText("This page could not be found.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to the member list" })).toHaveAttribute(
      "href",
      "/admin/members",
    );
    // The admin layout supplies the menu and the <main> landmark.
    expect(screen.queryByTestId("site-layout")).not.toBeInTheDocument();
    expect(screen.queryByRole("main")).not.toBeInTheDocument();
  });
});
