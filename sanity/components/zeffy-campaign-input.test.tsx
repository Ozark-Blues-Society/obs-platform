import { realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname } from "node:path";
import { studioTheme, ThemeProvider } from "@sanity/ui";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { set, setIfMissing, unset, type ObjectInputProps } from "sanity";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TICKET_SALES_PATH, type TicketSale } from "@/lib/zeffy/ticket-sale-link";
import {
  PROBLEM_MESSAGES,
  TicketSalePicker,
  ZeffyCampaignInput,
  loadTicketSales,
  type LoadResult,
  type PickerProblem,
  type ZeffyCampaignValue,
} from "./zeffy-campaign-input";

const sale = (n: number): TicketSale => ({
  id: `00000000-0000-4000-8300-01000000010${n}`,
  title: `Show ${n}`,
  url: `https://www.zeffy.com/en-US/ticketing/show-${n}`,
  // 8 PM in Fayetteville on January n, 2027.
  dates: [`2027-01-${String(n + 1).padStart(2, "0")}T02:00:00.000Z`],
});

const pageOf = (
  sales: TicketSale[],
  page = 1,
  pageCount = 1,
  total = sales.length,
): LoadResult => ({
  page: { sales, page, pageCount, total },
});

function inTheme(children: ReactNode) {
  return <ThemeProvider theme={studioTheme}>{children}</ThemeProvider>;
}

function setUp(results: LoadResult[], props: Partial<Parameters<typeof TicketSalePicker>[0]> = {}) {
  const load = vi.fn(async (page: number) => {
    void page;
    return results.length > 1 ? results.shift()! : results[0];
  });
  const onPick = vi.fn();
  const onRemove = vi.fn();
  const picker = (more: typeof props = {}) =>
    inTheme(
      <TicketSalePicker
        readOnly={false}
        onPick={onPick}
        onRemove={onRemove}
        load={load}
        {...props}
        {...more}
      />,
    );
  const { rerender } = render(picker());
  /** Renders the picker again with other props, as the field does when its value changes. */
  const update = (more: typeof props) => rerender(picker(more));
  return { load, onPick, onRemove, update };
}

/** A stand-in for the website that answers each request only when the test says so. */
function heldLoads() {
  const asked: ((result: LoadResult) => void)[] = [];
  const load = vi.fn(
    (page: number, signal: AbortSignal) =>
      new Promise<LoadResult>((resolve) => {
        void [page, signal];
        asked.push(resolve);
      }),
  );
  /** Answers the latest request (any earlier one was replaced, so the picker ignores it). */
  const answer = (result: LoadResult) => act(async () => asked.at(-1)!(result));
  return { load, answer };
}

/** Uses a control with the keyboard: it has focus, and Enter clicks it. */
function press(control: HTMLElement) {
  control.focus();
  fireEvent.click(control);
}

const status = () => screen.getByRole("status");
const theList = () => screen.getByRole("list", { name: "The Society's ticket sales on Zeffy" });
const LOADING = "Getting the ticket sales from Zeffy…";
const NO_SALES =
  "There are no ticket sales on Zeffy to pick from. Set up the ticket sale on Zeffy first, then select Refresh.";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("TicketSalePicker", () => {
  it("lists the ticket sales with their dates, and picks the one the editor links", async () => {
    const { onPick } = setUp([pageOf([sale(1), sale(2)])]);
    expect(
      screen.getByText("Pick the event’s ticket sale from the Society’s ticket sales on Zeffy."),
    ).toBeInTheDocument();
    const list = await screen.findByRole("list", { name: "The Society's ticket sales on Zeffy" });
    const items = within(list).getAllByRole("listitem");
    expect(items.map((item) => item.textContent)).toEqual([
      "Show 1Jan 1, 2027Link",
      "Show 2Jan 2, 2027Link",
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Link Show 2" }));
    expect(onPick).toHaveBeenCalledWith(sale(2));
  });

  it("names the linked ticket sale, marks it in the list, and removes it", async () => {
    const { onRemove } = setUp([pageOf([sale(1), sale(2)])], { linkedId: sale(2).id });
    await screen.findByRole("list");
    expect(
      screen.getByText("This event links to the ticket sale Show 2 (Jan 2, 2027)."),
    ).toBeInTheDocument();
    const linked = screen.getAllByRole("listitem")[1];
    expect(within(linked).getByText("Linked")).toBeInTheDocument();
    expect(within(linked).queryByRole("button")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Remove the ticket sale" }));
    expect(onRemove).toHaveBeenCalledTimes(1);
  });

  it("points at the web address field for a pasted ticket sale, or one on another page", async () => {
    setUp([pageOf([sale(1)])], { linkedUrl: "https://www.zeffy.com/en-US/ticketing/pasted" });
    await screen.findByRole("list");
    expect(
      screen.getByText("This event links to the ticket sale at the web address below."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove the ticket sale" })).toBeInTheDocument();
  });

  it("goes through the pages", async () => {
    const { load } = setUp([pageOf([sale(1)], 1, 2), pageOf([sale(2)], 2, 2)]);
    const pages = await screen.findByRole("navigation", { name: "Pages of ticket sales" });
    expect(pages).toHaveTextContent("Page 1 of 2");
    expect(within(pages).getByRole("button", { name: "Previous" })).toBeDisabled();
    fireEvent.click(within(pages).getByRole("button", { name: "Next" }));
    expect(await screen.findByText("Show 2")).toBeInTheDocument();
    expect(load.mock.calls.map(([page]) => page)).toEqual([1, 2]);
    const second = screen.getByRole("navigation", { name: "Pages of ticket sales" });
    expect(second).toHaveTextContent("Page 2 of 2");
    expect(within(second).getByRole("button", { name: "Next" })).toBeDisabled();
    expect(within(second).getByRole("button", { name: "Previous" })).toBeEnabled();
  });

  it("has no page buttons for one page, and Refresh asks again", async () => {
    const { load } = setUp([pageOf([sale(1)])]);
    await screen.findByRole("list");
    expect(screen.queryByRole("navigation")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
  });

  it("says how to add a ticket sale when there are none", async () => {
    setUp([pageOf([])]);
    expect(
      await screen.findByText(
        "There are no ticket sales on Zeffy to pick from. Set up the ticket sale on Zeffy first, then select Refresh.",
      ),
    ).toBeInTheDocument();
  });

  it.each([
    ["sign-in", ["Sign in to the website (opens a new tab)", "Try again"]],
    ["not-editor", ["Try again"]],
    ["not-connected", []],
    ["unreachable", ["Try again"]],
    ["busy", ["Try again"]],
    ["unavailable", ["Try again"]],
  ] as [PickerProblem, string[]][])(
    "without a list (%s), says why and points at the web address field",
    async (problem, actions) => {
      const { load } = setUp([{ problem }]);
      await screen.findByText(PROBLEM_MESSAGES[problem]);
      // Read out by screen readers when it appears.
      expect(screen.getByRole("status")).toHaveTextContent(PROBLEM_MESSAGES[problem]);
      expect(PROBLEM_MESSAGES[problem]).toMatch(/paste the ticket sale's web address below\.$/);
      expect(screen.queryByRole("list")).toBeNull();
      const controls = [...screen.queryAllByRole("link"), ...screen.queryAllByRole("button")];
      expect(controls.map((control) => control.textContent)).toEqual(actions);
      if (actions.includes("Try again")) {
        fireEvent.click(screen.getByRole("button", { name: "Try again" }));
        await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
      }
    },
  );

  it("says Zeffy isn't connected when it has no key, or doesn't answer", () => {
    expect(PROBLEM_MESSAGES["not-connected"]).toMatch(/^Zeffy isn't connected to the website yet/);
    expect(PROBLEM_MESSAGES.unreachable).toMatch(/^Zeffy isn't connected right now/);
  });

  it("opens the website's sign-in in a new tab, so the event stays open", async () => {
    setUp([{ problem: "sign-in" }]);
    const signIn = await screen.findByRole("link", {
      name: "Sign in to the website (opens a new tab)",
    });
    expect(signIn).toHaveAttribute("href", "/sign-in");
    expect(signIn).toHaveAttribute("target", "_blank");
    expect(signIn).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("can't link or remove anything while the event is read-only", async () => {
    setUp([pageOf([sale(1), sale(2)])], { readOnly: true, linkedId: sale(1).id });
    await screen.findByRole("list");
    expect(screen.getByRole("button", { name: "Link Show 2" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Remove the ticket sale" })).toBeDisabled();
  });
});

// Where focus goes after each control, and what a screen reader hears (op-tpw2.3). jsdom keeps
// focus on a button that becomes disabled, where Chrome drops it, so these check which element has
// focus, not only that the page doesn't.
describe("TicketSalePicker with the keyboard and a screen reader", () => {
  it("keeps focus on Next and Previous while there's another page that way", async () => {
    setUp([
      pageOf([sale(1)], 1, 3, 21),
      pageOf([sale(2)], 2, 3, 21),
      pageOf([sale(3)], 3, 3, 21),
      pageOf([sale(4)], 2, 3, 21),
    ]);
    const next = await screen.findByRole("button", { name: "Next" });
    press(next);
    await screen.findByText("Show 2");
    expect(next).toHaveFocus();
    press(next);
    await screen.findByText("Show 3");
    const previous = screen.getByRole("button", { name: "Previous" });
    press(previous);
    await screen.findByText("Show 4");
    expect(previous).toHaveFocus();
  });

  it("moves focus to the list when Next or Previous can't be used on the page that came", async () => {
    setUp([pageOf([sale(1)], 1, 2, 11), pageOf([sale(2)], 2, 2, 11), pageOf([sale(3)], 1, 2, 11)]);
    press(await screen.findByRole("button", { name: "Next" }));
    await screen.findByText("Show 2");
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
    expect(theList()).toHaveFocus();
    press(screen.getByRole("button", { name: "Previous" }));
    await screen.findByText("Show 3");
    expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled();
    expect(theList()).toHaveFocus();
  });

  const refresh = () => screen.getByRole("button", { name: "Refresh" });
  const tryAgain = () => screen.getByRole("button", { name: "Try again" });

  it.each([
    ["the list again", pageOf([sale(2)]), "Show 2", refresh],
    ["no ticket sales", pageOf([]), NO_SALES, refresh],
    ["a problem", { problem: "busy" }, PROBLEM_MESSAGES.busy, tryAgain],
  ] as [string, LoadResult, string, () => HTMLElement][])(
    "after Refresh gets %s, focus is on what's there to use",
    async (what, answer, shown, focused) => {
      void what;
      setUp([pageOf([sale(1)]), answer]);
      press(await screen.findByRole("button", { name: "Refresh" }));
      await screen.findByText(shown);
      expect(focused()).toHaveFocus();
    },
  );

  it.each([
    ["the same problem", { problem: "unreachable" }, PROBLEM_MESSAGES.unreachable, tryAgain],
    ["the list", pageOf([sale(1)]), "Show 1", theList],
    ["no ticket sales", pageOf([]), NO_SALES, refresh],
    [
      "Zeffy not connected, with nothing to use",
      { problem: "not-connected" },
      PROBLEM_MESSAGES["not-connected"],
      status,
    ],
  ] as [string, LoadResult, string, () => HTMLElement][])(
    "after Try again gets %s, focus is on what's there to use",
    async (what, answer, shown, focused) => {
      void what;
      const { load } = setUp([{ problem: "unreachable" }, answer]);
      press(await screen.findByRole("button", { name: "Try again" }));
      await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
      await screen.findByText(shown);
      expect(focused()).toHaveFocus();
    },
  );

  it("moves focus to what the field now links to, after Link and after Remove", async () => {
    const { onPick, onRemove, update } = setUp([pageOf([sale(1), sale(2)])]);
    press(await screen.findByRole("button", { name: "Link Show 2" }));
    expect(onPick).toHaveBeenCalledWith(sale(2));
    // The Studio hands the new value back, which turns Link into "Linked".
    update({ linkedId: sale(2).id, linkedUrl: sale(2).url });
    expect(document.activeElement?.textContent).toBe(
      "This event links to the ticket sale Show 2 (Jan 2, 2027).",
    );
    press(screen.getByRole("button", { name: "Remove the ticket sale" }));
    expect(onRemove).toHaveBeenCalledTimes(1);
    update({ linkedId: undefined, linkedUrl: undefined });
    expect(document.activeElement?.textContent).toBe(
      "Pick the event’s ticket sale from the Society’s ticket sales on Zeffy.",
    );
  });

  it("keeps the list and its buttons on screen while the next page loads", async () => {
    const { load, answer } = heldLoads();
    setUp([], { load });
    await answer(pageOf([sale(1)], 1, 2, 11));
    const list = theList();
    const next = screen.getByRole("button", { name: "Next" });
    press(next);
    expect(load).toHaveBeenLastCalledWith(2, expect.any(AbortSignal));
    // While page 2 loads, page 1 stays, marked busy, and Next keeps focus.
    expect(theList()).toBe(list);
    expect(within(list).getByText("Show 1")).toBeInTheDocument();
    expect(next).toHaveFocus();
    expect(list).toHaveAttribute("aria-busy", "true");
    await answer(pageOf([sale(2)], 2, 2, 11));
    expect(theList()).toBe(list);
    expect(list).toHaveAttribute("aria-busy", "false");
    expect(within(list).getByText("Show 2")).toBeInTheDocument();
  });

  it("reads everything out through one status region, there from the first render", async () => {
    const { load, answer } = heldLoads();
    setUp([], { load });
    const region = status();
    const onlyRegion = () => {
      expect(screen.getAllByRole("status")).toHaveLength(1);
      expect(status()).toBe(region);
    };
    expect(region).toHaveTextContent(LOADING);
    await answer({ problem: "busy" });
    onlyRegion();
    expect(region).toHaveTextContent(PROBLEM_MESSAGES.busy);
    press(tryAgain());
    expect(region).toHaveTextContent(LOADING);
    await answer(pageOf([sale(1), sale(2)], 1, 3, 21));
    onlyRegion();
    expect(region).toHaveTextContent("21 ticket sales on Zeffy. Page 1 of 3.");
    press(screen.getByRole("button", { name: "Next" }));
    expect(region).toHaveTextContent(LOADING);
    await answer(pageOf([sale(3)], 2, 3, 21));
    expect(region).toHaveTextContent("21 ticket sales on Zeffy. Page 2 of 3.");
    press(refresh());
    await answer(pageOf([sale(1)]));
    expect(region).toHaveTextContent("1 ticket sale on Zeffy.");
    press(refresh());
    await answer(pageOf([]));
    onlyRegion();
    expect(region).toHaveTextContent(NO_SALES);
  });

  it("doesn't move focus on the first load, or once the editor has gone to another field", async () => {
    render(<input aria-label="Another field" />);
    const field = screen.getByRole("textbox", { name: "Another field" });
    field.focus();
    const { load, answer } = heldLoads();
    const { update } = setUp([], { load });
    await answer(pageOf([sale(1)], 1, 2, 11));
    expect(field).toHaveFocus();
    // The editor asks for the last page, then goes to another field before it comes.
    press(screen.getByRole("button", { name: "Next" }));
    field.focus();
    await answer(pageOf([sale(2)], 2, 2, 11));
    expect(field).toHaveFocus();
    // The same after Link, when the field's new value comes back after the editor went on.
    press(screen.getByRole("button", { name: "Link Show 2" }));
    field.focus();
    update({ linkedId: sale(2).id, linkedUrl: sale(2).url });
    expect(screen.getByText("Linked")).toBeInTheDocument();
    expect(field).toHaveFocus();
  });
});

describe("loadTicketSales", () => {
  function answer(status: number, body: string) {
    const fetch = vi.fn(async () => new Response(body, { status }));
    vi.stubGlobal("fetch", fetch);
    return fetch;
  }

  it("asks the website for a page, with the editor's sign-in", async () => {
    const page = { sales: [sale(1)], page: 2, pageCount: 2, total: 11 };
    const fetch = answer(200, JSON.stringify(page));
    expect(await loadTicketSales(2, new AbortController().signal)).toEqual({ page });
    expect(fetch).toHaveBeenCalledWith(
      `${TICKET_SALES_PATH}?page=2`,
      expect.objectContaining({ credentials: "same-origin", cache: "no-store" }),
    );
  });

  it("passes on the website's reason, or says the list isn't available", async () => {
    answer(503, JSON.stringify({ problem: "busy", retryAfterSeconds: 60 }));
    expect(await loadTicketSales(1, new AbortController().signal)).toEqual({
      problem: "busy",
      retryAfterSeconds: 60,
    });
    answer(500, "<!doctype html><title>Error</title>");
    expect(await loadTicketSales(1, new AbortController().signal)).toEqual({
      problem: "unavailable",
    });
    answer(503, JSON.stringify({ problem: "something new" }));
    expect(await loadTicketSales(1, new AbortController().signal)).toEqual({
      problem: "unavailable",
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );
    expect(await loadTicketSales(1, new AbortController().signal)).toEqual({
      problem: "unavailable",
    });
  });
});

describe("ZeffyCampaignInput", () => {
  it("fills in the code and the web address from the ticket sale picked, and removes both", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ sales: [sale(1)], page: 1, pageCount: 1, total: 1 })),
    );
    const onChange = vi.fn();
    const renderDefault = vi.fn(() => <p>The field&rsquo;s own values</p>);
    const props = {
      value: undefined,
      onChange,
      readOnly: false,
      schemaType: { name: "zeffyCampaign" },
      renderDefault,
    } as unknown as ObjectInputProps<ZeffyCampaignValue>;
    const { rerender } = render(inTheme(<ZeffyCampaignInput {...props} />));
    expect(screen.getByText("The field’s own values")).toBeInTheDocument();
    expect(renderDefault).toHaveBeenCalledWith(props);

    fireEvent.click(await screen.findByRole("button", { name: "Link Show 1" }));
    expect(onChange).toHaveBeenCalledWith([
      setIfMissing({ _type: "zeffyCampaign" }),
      set(sale(1).id, ["campaignId"]),
      set(sale(1).url, ["url"]),
    ]);

    const linked = { _type: "zeffyCampaign", campaignId: sale(1).id, url: sale(1).url };
    rerender(inTheme(<ZeffyCampaignInput {...props} value={linked} />));
    expect(screen.getByText("Linked")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remove the ticket sale" }));
    expect(onChange).toHaveBeenLastCalledWith(unset());
  });
});

describe("Sanity UI", () => {
  // The site depends on @sanity/ui itself only for this input. The input has to use the Studio's own
  // copy: a second copy has no theme, and the input then fails in the Studio, with no build error.
  it("is the same copy the Studio uses", () => {
    const fromSite = createRequire(import.meta.url);
    const fromStudio = createRequire(fromSite.resolve("sanity/package.json"));
    const folder = (require: NodeJS.Require) =>
      realpathSync(dirname(require.resolve("@sanity/ui/package.json")));
    expect(folder(fromSite)).toBe(folder(fromStudio));
  });
});
