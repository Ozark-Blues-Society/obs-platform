import { realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname } from "node:path";
import { studioTheme, ThemeProvider } from "@sanity/ui";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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

const pageOf = (sales: TicketSale[], page = 1, pageCount = 1): LoadResult => ({
  page: { sales, page, pageCount, total: sales.length },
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
  render(
    inTheme(
      <TicketSalePicker
        readOnly={false}
        onPick={onPick}
        onRemove={onRemove}
        load={load}
        {...props}
      />,
    ),
  );
  return { load, onPick, onRemove };
}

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
