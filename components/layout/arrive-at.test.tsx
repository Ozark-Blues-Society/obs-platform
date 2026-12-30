import { render } from "@testing-library/react";
import { Activity } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ArriveAt } from "./arrive-at";

// Next.js gives each visit by a link an ID of its own. Back and Forward bring the old one back.
const router = vi.hoisted(() => ({ bfcacheId: "first visit" }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ ...router }) }));

describe("ArriveAt", () => {
  // jsdom has no layout, so it has no scrollIntoView either.
  const scrollIntoView = vi.fn();
  beforeEach(() => {
    Element.prototype.scrollIntoView = scrollIntoView;
  });
  afterEach(() => {
    scrollIntoView.mockReset();
    router.bfcacheId = "first visit";
    window.history.replaceState(null, "", "/");
  });

  const page = (mode: "visible" | "hidden" = "visible") => (
    <Activity mode={mode}>
      <section id="levels" />
      <section id="sponsor" />
      <ArriveAt id="sponsor" />
    </Activity>
  );

  it("goes to the section the visitor's link named, once", () => {
    window.history.replaceState(null, "", "/join#sponsor");
    const { rerender } = render(page());
    expect(scrollIntoView.mock.contexts).toEqual([document.getElementById("sponsor")]);
    // They leave the page, which Next.js keeps, and press Back: they may have scrolled since.
    rerender(page("hidden"));
    rerender(page());
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it("goes there again when they come by a link to a page they've seen before", () => {
    const { rerender } = render(page());
    expect(scrollIntoView).not.toHaveBeenCalled();
    rerender(page("hidden"));
    window.history.replaceState(null, "", "/join#sponsor");
    router.bfcacheId = "second visit";
    rerender(page());
    expect(scrollIntoView.mock.contexts).toEqual([document.getElementById("sponsor")]);
  });

  it("leaves everyone else where they are", () => {
    for (const address of ["/join", "/join#levels"]) {
      window.history.replaceState(null, "", address);
      render(page()).unmount();
    }
    expect(scrollIntoView).not.toHaveBeenCalled();
  });
});
