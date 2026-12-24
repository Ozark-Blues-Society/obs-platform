import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import Home from "./page";

// The home page reads Sanity on the server (components/home/home-page.test.tsx tests it).
vi.mock("@/components/home/home-page", () => ({
  HomePage: () => <h1>Live music, local players.</h1>,
}));

describe("Home page", () => {
  // The site layout supplies the <main> landmark (app/(site)/layout.tsx), so the page has none.
  it("renders the home page, with no main landmark of its own", () => {
    render(<Home />);

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Live music, local players.",
    );
    expect(screen.queryByRole("main")).not.toBeInTheDocument();
  });
});
