import { render } from "@testing-library/react";
import { Activity, StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ArriveAt } from "./arrive-at";

// Next.js gives each visit by a link an ID of its own. Back and Forward bring the old one back.
const router = vi.hoisted(() => ({ bfcacheId: "first visit" }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ ...router }) }));

describe("ArriveAt", () => {
  // jsdom has no layout, so it has no scrollIntoView or ResizeObserver either.
  const scrollIntoView = vi.fn();
  const watching = new Map<() => void, Element>();
  /** The browser lays the page out: the first time, or again once `grown` has a new height. */
  const layOut = (grown: Element = document.getElementById("sponsor")!) =>
    watching.forEach((part, tell) => part.contains(grown) && tell());
  beforeEach(() => {
    Element.prototype.scrollIntoView = scrollIntoView;
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(private tell: () => void) {}
        observe = (part: Element) => watching.set(this.tell, part);
        disconnect = () => watching.delete(this.tell);
      },
    );
  });
  afterEach(() => {
    scrollIntoView.mockReset();
    vi.unstubAllGlobals();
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

  it("goes to the section the visitor's link named, once a visit", () => {
    window.history.replaceState(null, "", "/join#sponsor");
    const { rerender } = render(page());
    layOut();
    expect(new Set(scrollIntoView.mock.contexts)).toEqual(
      new Set([document.getElementById("sponsor")]),
    );
    scrollIntoView.mockClear();
    // They leave the page, which Next.js keeps, and press Back: they may have scrolled since.
    rerender(page("hidden"));
    layOut();
    rerender(page());
    layOut();
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it("goes there again when they come by a link to a page they've seen before", () => {
    const { rerender } = render(page());
    layOut();
    expect(scrollIntoView).not.toHaveBeenCalled();
    rerender(page("hidden"));
    window.history.replaceState(null, "", "/join#sponsor");
    router.bfcacheId = "second visit";
    rerender(page());
    expect(scrollIntoView.mock.contexts).toEqual([document.getElementById("sponsor")]);
  });

  it("goes there again as photos above it load, until the visitor scrolls", () => {
    window.history.replaceState(null, "", "/join#sponsor");
    // Going to the section leaves the page 900 pixels down.
    scrollIntoView.mockImplementation(() => vi.stubGlobal("scrollY", 900));
    // In development, React runs each effect twice.
    render(<StrictMode>{page()}</StrictMode>);
    layOut();
    scrollIntoView.mockClear();
    vi.stubGlobal("scrollY", 899.5); // as a phone rounds it
    layOut();
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    vi.stubGlobal("scrollY", 700);
    layOut();
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it("stays where it is when the menu in the header opens", () => {
    window.history.replaceState(null, "", "/join#sponsor");
    const { getByRole } = render(
      <>
        <header />
        <main>{page()}</main>
      </>,
    );
    layOut();
    scrollIntoView.mockClear();
    layOut(getByRole("banner"));
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it("lets the browser return to the place they left, on a page Next.js didn't keep", () => {
    window.history.replaceState(null, "", "/join#sponsor");
    scrollIntoView.mockImplementation(() => vi.stubGlobal("scrollY", 900));
    render(page());
    // The browser scrolls once the page is there, before it's laid out again.
    scrollIntoView.mockClear();
    vi.stubGlobal("scrollY", 300);
    layOut();
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it("leaves everyone else where they are", () => {
    for (const address of ["/join", "/join#levels"]) {
      window.history.replaceState(null, "", address);
      const { unmount } = render(page());
      layOut();
      unmount();
    }
    expect(scrollIntoView).not.toHaveBeenCalled();
  });
});
