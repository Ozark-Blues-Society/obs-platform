import { studioTheme, ThemeProvider } from "@sanity/ui";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { evaluate, parse } from "groq-js";
import { RouterProvider, route } from "sanity/router";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  TICKET_SALES_IMPORT_PATH,
  type ImportClient,
  type ImportableTicketSale,
  type ImportedEventDraft,
} from "@/lib/zeffy/ticket-sale-import";
import {
  IMPORT_PROBLEM_MESSAGES,
  TicketSaleImport,
  ZeffyImportTool,
  draftName,
  loadImportableTicketSales,
  type DraftLinkProps,
  type ImportLoadResult,
  type ImportProblem,
} from "./zeffy-import-tool";

// The Studio's Sanity client, for the tool as the Studio shows it (the rest of the file passes a
// stand-in to TicketSaleImport directly).
const studio = vi.hoisted(() => ({ useClient: vi.fn() }));
vi.mock("sanity", async (importOriginal) => ({
  ...(await importOriginal<typeof import("sanity")>()),
  useClient: studio.useClient,
}));

/** A ticket sale on Zeffy: the n-th, on January n + 1, 2027 at 7 PM in Fayetteville. */
const sale = (n: number, changes: Partial<ImportableTicketSale> = {}): ImportableTicketSale => ({
  id: `00000000-0000-4000-8300-01000000010${n}`,
  title: `Show ${n}`,
  url: `https://www.zeffy.com/en-US/ticketing/show-${n}`,
  dates: [`2027-01-${String(n + 2).padStart(2, "0")}T01:00:00.000Z`],
  description: `Show ${n}, live.`,
  ...changes,
});

/**
 * A stand-in for the Studio's Sanity client over a dataset of its own: queries run on groq-js,
 * Sanity's own GROQ engine, and createMissing creates each document whose ID isn't there yet.
 */
function sanityStandIn(documents: Record<string, unknown>[] = []) {
  const dataset = [...documents];
  const created: ImportedEventDraft[][] = [];
  const client: ImportClient = {
    query: vi.fn(async (query: string, params: Record<string, unknown>) =>
      (await evaluate(parse(query), { dataset, params })).get(),
    ),
    createMissing: vi.fn(async (drafts: ImportedEventDraft[]) => {
      created.push(drafts);
      const made = drafts.filter((draft) => !dataset.some((each) => each._id === draft._id));
      dataset.push(...made);
      return made.map((draft) => draft._id);
    }),
  };
  return { dataset, client, created };
}

function DraftLink({ id, children }: DraftLinkProps) {
  return <a href={`/studio/intent/edit/id=${id};type=event/`}>{children}</a>;
}

function setUp(answers: ImportLoadResult[], client: ImportClient = sanityStandIn().client) {
  const load = vi.fn(async (signal: AbortSignal) => {
    void signal;
    return answers.length > 1 ? answers.shift()! : answers[0];
  });
  render(
    <ThemeProvider theme={studioTheme}>
      <TicketSaleImport client={client} load={load} DraftLink={DraftLink} />
    </ThemeProvider>,
  );
  return { load };
}

const status = () => screen.getByRole("status");
const listName = "Ticket sales on Zeffy that no event links to";
const theList = () => screen.getByRole("list", { name: listName });
const createButton = () => screen.getByRole("button", { name: /^Create draft events/ });

/** Uses a control with the keyboard: it has focus, and Enter clicks it. */
function press(control: HTMLElement) {
  control.focus();
  fireEvent.click(control);
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("TicketSaleImport", () => {
  it("lists the ticket sales no event links to, with their dates and what each makes", async () => {
    const { client } = sanityStandIn([
      // Linked by a draft and by a published event, by code or by web address.
      { _id: "drafts.e1", _type: "event", zeffyCampaign: { campaignId: sale(1).id } },
      { _id: "e2", _type: "event", zeffyCampaign: { url: sale(2).url } },
    ]);
    const weekly = sale(4, {
      dates: ["2027-02-26T01:00:00.000Z", "2027-03-05T01:00:00.000Z"],
    });
    setUp([{ sales: [sale(1), sale(2), sale(3), weekly, sale(5, { dates: [] })] }], client);
    expect(screen.getByRole("heading", { level: 1, name: "Import from Zeffy" })).toBeVisible();
    const items = within(await screen.findByRole("list", { name: listName })).getAllByRole(
      "listitem",
    );
    expect(items.map((item) => item.textContent)).toEqual([
      "Show 3Jan 4, 2027Makes 1 draft event.",
      "Show 4Feb 25, 2027 · Mar 4, 2027Makes 1 draft event that repeats every week until Mar 4, 2027.",
      "Show 5No dates on ZeffyMakes 1 draft event without a date: Zeffy has none.",
    ]);
    expect(status()).toHaveTextContent("3 ticket sales on Zeffy that no event links to yet.");
    // Each box is named by its ticket sale and described by its dates.
    const box = screen.getByRole("checkbox", { name: "Show 3" });
    expect(box).toHaveAccessibleDescription("Jan 4, 2027 Makes 1 draft event.");
  });

  it("creates draft events of the ticket sales picked, and links to each", async () => {
    const { client, created } = sanityStandIn();
    const twoDays = sale(2, { dates: ["2027-01-17T01:00:00.000Z", "2027-01-18T01:00:00.000Z"] });
    setUp([{ sales: [sale(1), twoDays, sale(3)] }], client);
    await screen.findByRole("list", { name: listName });
    expect(createButton()).toBeDisabled();
    expect(screen.getByText("Tick the ticket sales to import first.")).toBeVisible();

    fireEvent.click(screen.getByRole("checkbox", { name: "Show 1" }));
    expect(createButton()).toHaveAccessibleName("Create draft events");
    fireEvent.click(screen.getByRole("checkbox", { name: "Show 2" }));
    press(createButton());
    expect(createButton()).toHaveAccessibleName("Create draft events for 2 ticket sales");

    const outcome = await screen.findByText(
      "Created 3 draft events. Open each one to add the venue and the category, then publish it.",
    );
    expect(created).toHaveLength(1);
    expect(created[0].map((draft) => [draft._id, draft.slug.current, draft.start])).toEqual([
      [`drafts.zeffy-${sale(1).id}`, "show-1", "2027-01-03T01:00:00.000Z"],
      [`drafts.zeffy-${twoDays.id}-1800147600`, "show-2-2027-01-16", "2027-01-17T01:00:00.000Z"],
      [`drafts.zeffy-${twoDays.id}-1800234000`, "show-2-2027-01-17", "2027-01-18T01:00:00.000Z"],
    ]);
    const links = within(screen.getByRole("list", { name: "The draft events created" }))
      .getAllByRole("link")
      .map((link) => [link.textContent, link.getAttribute("href")]);
    expect(links).toEqual([
      ["Show 1, Jan 2, 2027", `/studio/intent/edit/id=zeffy-${sale(1).id};type=event/`],
      ["Show 2, Jan 16, 2027", `/studio/intent/edit/id=zeffy-${twoDays.id}-1800147600;type=event/`],
      ["Show 2, Jan 17, 2027", `/studio/intent/edit/id=zeffy-${twoDays.id}-1800234000;type=event/`],
    ]);
    // Focus goes to what the import made; the imported ticket sales leave the list.
    expect(document.activeElement).toBe(outcome.parentElement?.parentElement);
    expect(
      within(theList())
        .getAllByRole("listitem")
        .map((item) => item.firstChild?.textContent),
    ).toEqual([expect.stringContaining("Show 3")]);
    expect(status()).toHaveTextContent("1 ticket sale on Zeffy that no event links to yet.");
  });

  it("offers an imported ticket sale no more, after Refresh too", async () => {
    const { client, created } = sanityStandIn();
    setUp([{ sales: [sale(1)] }], client);
    await screen.findByRole("list", { name: listName });
    fireEvent.click(screen.getByRole("checkbox", { name: "Show 1" }));
    fireEvent.click(createButton());
    await screen.findByText(/^Created 1 draft event\./);
    expect(status()).toHaveTextContent(/^Every ticket sale on Zeffy has an event that links to it/);
    expect(screen.queryByRole("list", { name: listName })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(client.query).toHaveBeenCalledTimes(3));
    // What the import made stays listed, with its link.
    expect(screen.getByRole("link", { name: "Show 1, Jan 2, 2027" })).toBeVisible();
    expect(status()).toHaveTextContent(/^Every ticket sale on Zeffy has an event that links to it/);
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(created).toHaveLength(1);
  });

  it("says when another editor's events link to a ticket sale by the time it runs", async () => {
    const { client, dataset } = sanityStandIn();
    setUp([{ sales: [sale(1), sale(2)] }], client);
    await screen.findByRole("list", { name: listName });
    // Meanwhile, someone links an event to Show 2.
    dataset.push({ _id: "drafts.e9", _type: "event", zeffyCampaign: { campaignId: sale(2).id } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Show 1" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Show 2" }));
    fireEvent.click(createButton());
    await screen.findByText(/^Created 1 draft event\./);
    expect(
      screen.getByText("Nothing was made for Show 2: events link to it by now."),
    ).toBeVisible();
    expect(dataset.map((document) => document._id)).toEqual([
      "drafts.e9",
      `drafts.zeffy-${sale(1).id}`,
    ]);
  });

  it("says nothing changed when Sanity refuses, and keeps the ticket sales picked", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const { client } = sanityStandIn();
    vi.mocked(client.createMissing).mockRejectedValueOnce(new Error("Insufficient permissions"));
    setUp([{ sales: [sale(1)] }], client);
    await screen.findByRole("list", { name: listName });
    fireEvent.click(screen.getByRole("checkbox", { name: "Show 1" }));
    press(createButton());
    const failed = await screen.findByText(
      /^The draft events couldn't be created, so nothing changed\./,
    );
    expect(document.activeElement).toBe(failed.parentElement?.parentElement);
    expect(logged).toHaveBeenCalledWith(
      "Creating the draft events from Zeffy failed:",
      expect.any(Error),
    );
    expect(screen.getByRole("checkbox", { name: "Show 1" })).toBeChecked();
    expect(createButton()).toBeEnabled();
  });

  it("can't start a second import, or change the picks, while one runs", async () => {
    const { client } = sanityStandIn();
    let finish = () => {};
    vi.mocked(client.createMissing).mockImplementationOnce(
      (drafts) =>
        new Promise((resolve) => {
          finish = () => resolve(drafts.map((draft) => draft._id));
        }),
    );
    setUp([{ sales: [sale(1), sale(2)] }], client);
    await screen.findByRole("list", { name: listName });
    fireEvent.click(screen.getByRole("checkbox", { name: "Show 1" }));
    fireEvent.click(createButton());
    await waitFor(() => expect(status()).toHaveTextContent("Creating the draft events…"));
    expect(createButton()).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: "Show 2" })).toBeDisabled();
    fireEvent.click(createButton());
    await act(async () => finish());
    await screen.findByText(/^Created 1 draft event\./);
    expect(client.createMissing).toHaveBeenCalledTimes(1);
  });

  it("says when there's nothing to import", async () => {
    setUp([{ sales: [] }]);
    await waitFor(() =>
      expect(status()).toHaveTextContent(
        "There are no ticket sales on Zeffy to import. Set up the ticket sale on Zeffy first, then select Refresh.",
      ),
    );
    expect(screen.queryByRole("button", { name: /^Create draft events/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Refresh" })).toBeEnabled();
  });

  it.each(["sign-in", "not-editor", "unreachable", "busy", "unavailable"] as ImportProblem[])(
    "says why there's no list (%s), with Try again",
    async (problem) => {
      setUp([{ problem }]);
      await waitFor(() => expect(status()).toHaveTextContent(IMPORT_PROBLEM_MESSAGES[problem]));
      expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled();
      expect(screen.queryByRole("checkbox")).toBeNull();
    },
  );

  it("says Zeffy isn't connected, with nothing to try again", async () => {
    setUp([{ problem: "not-connected" }]);
    await waitFor(() =>
      expect(status()).toHaveTextContent(IMPORT_PROBLEM_MESSAGES["not-connected"]),
    );
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("opens the website's sign-in in a new tab, so the Studio stays open", async () => {
    setUp([{ problem: "sign-in" }]);
    const link = await screen.findByRole("link", {
      name: "Sign in to the website (opens a new tab)",
    });
    expect(link).toHaveAttribute("href", "/sign-in");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("says so when the Studio can't read which ticket sales events link to", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const { client } = sanityStandIn();
    vi.mocked(client.query).mockRejectedValueOnce(new Error("Network error"));
    setUp([{ sales: [sale(1)] }], client);
    await waitFor(() => expect(status()).toHaveTextContent(IMPORT_PROBLEM_MESSAGES.studio));
    expect(logged).toHaveBeenCalledWith(
      "Reading the events' Zeffy ticket sales failed:",
      expect.any(Error),
    );
    expect(screen.queryByRole("checkbox")).toBeNull();

    // Try again moves focus to the list that took its place.
    press(screen.getByRole("button", { name: "Try again" }));
    await screen.findByRole("list", { name: listName });
    expect(document.activeElement).toBe(theList());
  });

  it("reads everything out through one status region, there from the first render", async () => {
    setUp([{ problem: "busy" }, { sales: [sale(1)] }]);
    const region = status();
    expect(region).toHaveTextContent("Getting the ticket sales from Zeffy…");
    await waitFor(() => expect(region).toHaveTextContent(IMPORT_PROBLEM_MESSAGES.busy));
    press(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() =>
      expect(region).toHaveTextContent("1 ticket sale on Zeffy that no event links to yet."),
    );
    expect(screen.getAllByRole("status")).toEqual([region]);
  });
});

describe("draftName", () => {
  const draft = (changes: Partial<ImportedEventDraft>): ImportedEventDraft => ({
    _id: "drafts.zeffy-x",
    _type: "event",
    title: "Show",
    slug: { _type: "slug", current: "show" },
    recurrence: { frequency: "none" },
    visibility: { _type: "visibility", audience: "everyone" },
    zeffyCampaign: { _type: "zeffyCampaign", campaignId: "x", url: "https://www.zeffy.com/x" },
    ...changes,
  });

  it("names a draft by its title and its date in Central Time", () => {
    // 9 PM on January 14 in Fayetteville.
    expect(draftName(draft({ start: "2027-01-15T03:00:00.000Z" }))).toBe("Show, Jan 14, 2027");
    expect(
      draftName(
        draft({
          start: "2027-02-26T01:00:00.000Z",
          recurrence: { frequency: "weekly", until: "2027-03-18" },
        }),
      ),
    ).toBe("Show, from Feb 25, 2027, every week");
    expect(
      draftName(
        draft({
          start: "2027-02-06T02:00:00.000Z",
          recurrence: { frequency: "monthly", until: "2027-04-02" },
        }),
      ),
    ).toBe("Show, from Feb 5, 2027, every month");
    expect(draftName(draft({}))).toBe("Show, no date yet");
  });
});

describe("loadImportableTicketSales", () => {
  function answering(status: number, body: unknown) {
    const fetch = vi.fn(async () => new Response(JSON.stringify(body), { status }));
    vi.stubGlobal("fetch", fetch);
    return fetch;
  }

  it("asks the website for the ticket sales, with the editor's sign-in", async () => {
    const fetch = answering(200, { sales: [sale(1)] });
    expect(await loadImportableTicketSales(new AbortController().signal)).toEqual({
      sales: [sale(1)],
    });
    expect(fetch).toHaveBeenCalledWith(
      TICKET_SALES_IMPORT_PATH,
      expect.objectContaining({ credentials: "same-origin", cache: "no-store" }),
    );
  });

  it("passes on the website's reason, or says the list isn't available", async () => {
    answering(403, { problem: "not-editor" });
    expect(await loadImportableTicketSales(new AbortController().signal)).toEqual({
      problem: "not-editor",
    });
    answering(503, { problem: "busy", retryAfterSeconds: 30 });
    expect(await loadImportableTicketSales(new AbortController().signal)).toEqual({
      problem: "busy",
    });
    for (const body of [{ problem: "made-up" }, { sales: [{ id: 1 }] }, "<html>", null]) {
      answering(200, body);
      expect(await loadImportableTicketSales(new AbortController().signal)).toEqual({
        problem: "unavailable",
      });
    }
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))),
    );
    expect(await loadImportableTicketSales(new AbortController().signal)).toEqual({
      problem: "unavailable",
    });
  });

  it("rejects only when the request is aborted", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Promise.reject(new DOMException("Aborted", "AbortError"))),
    );
    const controller = new AbortController();
    controller.abort();
    await expect(loadImportableTicketSales(controller.signal)).rejects.toThrow("Aborted");
  });
});

describe("ZeffyImportTool", () => {
  it("reads with drafts and creates only missing documents, with the editor's Sanity client", async () => {
    const commit = vi.fn(async () => ({
      transactionId: "t1",
      documentIds: [],
      // Another editor's import made the second one a moment before. For a document that's
      // there, Sanity answers "update" and leaves its content as it was (checked live).
      results: [
        { id: `drafts.zeffy-${sale(1).id}`, operation: "create" },
        { id: `drafts.zeffy-${sale(2).id}`, operation: "update" },
      ],
    }));
    const createIfNotExists = vi.fn((draft: ImportedEventDraft) => {
      void draft;
      return transaction;
    });
    const transaction = { createIfNotExists, commit };
    const fetched: unknown[][] = [];
    const sanity = {
      fetch: vi.fn(async (...args: unknown[]) => {
        fetched.push(args);
        return String(args[0]).trimStart().startsWith("{") ? { links: [], ids: [], slugs: [] } : [];
      }),
      transaction: vi.fn(() => transaction),
    };
    studio.useClient.mockReturnValue(sanity);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ sales: [sale(1), sale(2)] })),
    );
    // The Studio's own router, with its intent links, under the Studio's address.
    render(
      <ThemeProvider theme={studioTheme}>
        <RouterProvider
          router={route.create("/studio", [route.intents("/intent")])}
          state={{}}
          onNavigate={() => {}}
        >
          <ZeffyImportTool />
        </RouterProvider>
      </ThemeProvider>,
    );
    await screen.findByRole("list", { name: listName });
    fireEvent.click(screen.getByRole("checkbox", { name: "Show 1" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Show 2" }));
    fireEvent.click(createButton());
    await screen.findByText(/^Created 1 draft event\./);

    expect(studio.useClient).toHaveBeenCalledWith({ apiVersion: "2026-11-26" });
    // Every read sees drafts and release copies.
    expect(fetched.map((args) => args[2])).toEqual([
      { perspective: "raw" },
      { perspective: "raw" },
    ]);
    expect(createIfNotExists.mock.calls.map(([draft]) => draft._id)).toEqual([
      `drafts.zeffy-${sale(1).id}`,
      `drafts.zeffy-${sale(2).id}`,
    ]);
    expect(commit).toHaveBeenCalledTimes(1);
    expect(
      screen.getByText("Nothing was made for Show 2: events link to it by now."),
    ).toBeVisible();
    // The created draft opens in the Studio's editor.
    expect(screen.getByRole("link", { name: "Show 1, Jan 2, 2027" })).toHaveAttribute(
      "href",
      `/studio/intent/edit/id=zeffy-${sale(1).id};type=event/`,
    );
  });
});
