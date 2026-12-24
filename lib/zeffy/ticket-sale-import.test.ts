import { evaluate, parse } from "groq-js";
import { describe, expect, it, vi } from "vitest";
import { ticketingCampaign } from "./fixtures";
import {
  EVENT_LINKS_QUERY,
  IMPORT_CHECK_QUERY,
  descriptionBlocks,
  eventDatesFor,
  eventDrafts,
  importSummary,
  importTicketSales,
  namesToLookUp,
  randomSuffix,
  slugFor,
  unlinkedTicketSales,
  type ImportClient,
  type ImportableTicketSale,
} from "./ticket-sale-import";

/** The fixture's ticket sale as the import gets it: two evenings, Jan 16 and 17, 2027, 7 PM. */
const weekend: ImportableTicketSale = {
  id: ticketingCampaign.id,
  title: ticketingCampaign.title,
  url: ticketingCampaign.url,
  dates: ticketingCampaign.occurrences.map((occurrence) =>
    new Date(occurrence.start * 1000).toISOString(),
  ),
  description: ticketingCampaign.description,
};
const CAMPAIGN = ticketingCampaign.id;

function sale(changes: Partial<ImportableTicketSale> = {}): ImportableTicketSale {
  return { ...weekend, ...changes };
}

const none = { frequency: "none" };

// Thursdays at 7 PM in Fayetteville, across the start of daylight saving time (March 14, 2027).
const THURSDAYS = [
  "2027-02-26T01:00:00.000Z",
  "2027-03-05T01:00:00.000Z",
  "2027-03-12T01:00:00.000Z",
  "2027-03-19T00:00:00.000Z",
];
// First Fridays at 8 PM: February, March and April 2027.
const FIRST_FRIDAYS = [
  "2027-02-06T02:00:00.000Z",
  "2027-03-06T02:00:00.000Z",
  "2027-04-03T01:00:00.000Z",
];
// Last Fridays at 7 PM, from January 29 (a fifth Friday): the calendar's "last week" rule.
const LAST_FRIDAYS = [
  "2027-01-30T01:00:00.000Z",
  "2027-02-27T01:00:00.000Z",
  "2027-03-27T00:00:00.000Z",
];

describe("unlinkedTicketSales", () => {
  const other = sale({ id: "campaign-other", url: "https://www.zeffy.com/en-US/ticketing/other" });

  it("leaves out the ticket sales an event links to, by campaign code or the same web address", () => {
    expect(
      unlinkedTicketSales([weekend, other], [{ campaignId: CAMPAIGN, url: weekend.url }]),
    ).toEqual([other]);
    // A pasted address has no campaign code.
    expect(unlinkedTicketSales([weekend, other], [{ url: weekend.url }])).toEqual([other]);
    expect(unlinkedTicketSales([weekend, other], [{ campaignId: CAMPAIGN, url: null }])).toEqual([
      other,
    ]);
  });

  it("keeps every ticket sale when no event links to one", () => {
    expect(unlinkedTicketSales([weekend, other], [])).toEqual([weekend, other]);
    expect(
      unlinkedTicketSales(
        [weekend, other],
        [
          {},
          { campaignId: null, url: null },
          { campaignId: 7, url: ["x"] },
          { url: "https://x.example" },
        ],
      ),
    ).toEqual([weekend, other]);
  });

  it("counts drafts' and published events' links alike, with the query the Studio runs", async () => {
    const dataset = [
      {
        _id: "drafts.e1",
        _type: "event",
        zeffyCampaign: { campaignId: CAMPAIGN, url: weekend.url },
      },
      { _id: "e2", _type: "event", zeffyCampaign: { url: "https://www.zeffy.com/x" } },
      { _id: "e3", _type: "event", title: "No ticket sale" },
      { _id: "p1", _type: "page", zeffyCampaign: { campaignId: "campaign-other" } },
    ];
    const links = await (await evaluate(parse(EVENT_LINKS_QUERY), { dataset })).get();
    expect(links).toEqual([
      { campaignId: CAMPAIGN, url: weekend.url },
      { campaignId: null, url: "https://www.zeffy.com/x" },
    ]);
    expect(unlinkedTicketSales([weekend, other], links)).toEqual([other]);
  });
});

describe("eventDatesFor: how a ticket sale's dates become events", () => {
  it("makes one event without a date when Zeffy has none, and one event for one date", () => {
    expect(eventDatesFor([])).toEqual([{ start: null, recurrence: none }]);
    expect(eventDatesFor(["2027-01-17T01:00:00.000Z"])).toEqual([
      { start: "2027-01-17T01:00:00.000Z", recurrence: none },
    ]);
    // The same start twice is one date.
    expect(eventDatesFor(["2027-01-17T01:00:00.000Z", "2027-01-17T01:00:00Z"])).toEqual([
      { start: "2027-01-17T01:00:00.000Z", recurrence: none },
    ]);
  });

  it("makes one weekly event of dates a week apart, at the same time across a clock change", () => {
    expect(eventDatesFor([...THURSDAYS].reverse())).toEqual([
      { start: THURSDAYS[0], recurrence: { frequency: "weekly", until: "2027-03-18" } },
    ]);
    // Two dates a week apart repeat too.
    expect(eventDatesFor(THURSDAYS.slice(0, 2))).toEqual([
      { start: THURSDAYS[0], recurrence: { frequency: "weekly", until: "2027-03-04" } },
    ]);
  });

  it("makes one monthly event of dates on the same weekday of the month", () => {
    expect(eventDatesFor(FIRST_FRIDAYS)).toEqual([
      { start: FIRST_FRIDAYS[0], recurrence: { frequency: "monthly", until: "2027-04-02" } },
    ]);
    expect(eventDatesFor(LAST_FRIDAYS)).toEqual([
      { start: LAST_FRIDAYS[0], recurrence: { frequency: "monthly", until: "2027-03-26" } },
    ]);
  });

  it("makes one event per date when no repeat gives exactly those dates", () => {
    const each = (dates: string[]) => dates.map((start) => ({ start, recurrence: none }));
    // The fixture's Saturday and Sunday evenings.
    expect(eventDatesFor(weekend.dates)).toEqual(each(weekend.dates));
    // A week left out.
    const skipped = [THURSDAYS[0], THURSDAYS[1], THURSDAYS[3]];
    expect(eventDatesFor(skipped)).toEqual(each(skipped));
    // One week an hour later.
    const later = [THURSDAYS[0], "2027-03-05T02:00:00.000Z", THURSDAYS[2]];
    expect(eventDatesFor(later)).toEqual(each(later));
    // A first Friday, then a second one.
    const fridays = [FIRST_FRIDAYS[0], "2027-03-13T02:00:00.000Z"];
    expect(eventDatesFor(fridays)).toEqual(each(fridays));
  });
});

describe("importSummary", () => {
  it("says what the import makes, with dates in Central Time", () => {
    expect(importSummary([])).toBe("Makes 1 draft event without a date: Zeffy has none.");
    expect(importSummary([THURSDAYS[0]])).toBe("Makes 1 draft event.");
    expect(importSummary(THURSDAYS)).toBe(
      "Makes 1 draft event that repeats every week until Mar 18, 2027.",
    );
    expect(importSummary(FIRST_FRIDAYS)).toBe(
      "Makes 1 draft event that repeats every month until Apr 2, 2027.",
    );
    expect(importSummary(weekend.dates)).toBe("Makes 2 draft events, one for each date.");
  });
});

describe("descriptionBlocks", () => {
  const texts = (description: string) =>
    descriptionBlocks(description).map((block) =>
      block.listItem ? `${block.listItem}: ${block.children[0].text}` : block.children[0].text,
    );

  it("makes a paragraph of each part of plain text between blank lines, keeping line breaks", () => {
    expect(texts("Two nights of Ozarks blues.")).toEqual(["Two nights of Ozarks blues."]);
    expect(texts("Doors at 6.\r\nMusic at 7.\r\n\r\n  Bring a   chair. \n \n\n")).toEqual([
      "Doors at 6.\nMusic at 7.",
      "Bring a chair.",
    ]);
    expect(texts("I <3 the blues & BBQ")).toEqual(["I <3 the blues & BBQ"]);
    expect(descriptionBlocks("")).toEqual([]);
    expect(descriptionBlocks(" \n\n ")).toEqual([]);
  });

  it("keeps the text of HTML: paragraphs, headings, list items and line breaks", () => {
    const html = `<h2>Winter Blues</h2>
      <p>Two nights of <strong>Ozarks</strong> blues &amp; <a href="https://example.com">BBQ</a>.<br>Doors at 6.</p>
      <ul><li>Bring a chair</li><li>Cash bar</li></ul>
      <ol><li>Friday</li></ol>
      <script>alert("no")</script><style>p { color: red }</style>
      <p>  </p><div>Last   line</div>`;
    expect(texts(html)).toEqual([
      "Winter Blues",
      "Two nights of Ozarks blues & BBQ.\nDoors at 6.",
      "bullet: Bring a chair",
      "bullet: Cash bar",
      "number: Friday",
      "Last line",
    ]);
  });

  it("stores each paragraph as rich text does, with keys of its own", () => {
    expect(descriptionBlocks("<ul><li>One</li></ul><p>Two</p>")).toEqual([
      {
        _type: "block",
        _key: "zeffy-0",
        style: "normal",
        listItem: "bullet",
        level: 1,
        markDefs: [],
        children: [{ _type: "span", _key: "zeffy-0-text", text: "One", marks: [] }],
      },
      {
        _type: "block",
        _key: "zeffy-1",
        style: "normal",
        markDefs: [],
        children: [{ _type: "span", _key: "zeffy-1-text", text: "Two", marks: [] }],
      },
    ]);
  });

  it("never runs or loads anything in the HTML", () => {
    const ran = vi.fn();
    vi.stubGlobal("zeffyImportRan", ran);
    try {
      expect(
        texts(
          '<img src="https://example.com/x.png" onerror="zeffyImportRan()">Hi<script>zeffyImportRan()</script>',
        ),
      ).toEqual(["Hi"]);
    } finally {
      vi.unstubAllGlobals();
    }
    expect(ran).not.toHaveBeenCalled();
  });
});

describe("slugFor", () => {
  it("makes a web address from the title, as the Studio's Generate button does", () => {
    expect(slugFor("Members' Jam & Social")).toBe("members-jam-and-social");
    expect(slugFor("Café Blues: Rock ’n’ Roll!")).toBe("cafe-blues-rock-n-roll");
    expect(slugFor("Winter Blues Weekend", "2027-01-16")).toBe("winter-blues-weekend-2027-01-16");
    expect(slugFor("¡¿?!")).toBe("event");
    expect(slugFor("", "2027-01-16")).toBe("event-2027-01-16");
  });

  it("stays within 96 characters, ending included, and never ends a part with a hyphen", () => {
    const long = `${"a".repeat(80)} ${"b".repeat(30)}`;
    expect(slugFor(long)).toBe(`${"a".repeat(80)}-${"b".repeat(15)}`);
    const cut = slugFor(long, "2027-01-16");
    expect(cut).toBe(`${"a".repeat(80)}-${"b".repeat(4)}-2027-01-16`);
    expect(cut.length).toBe(96);
    expect(slugFor(`${"a".repeat(84)} b`, "2027-01-16")).toBe(`${"a".repeat(84)}-2027-01-16`);
  });
});

describe("eventDrafts", () => {
  const nothingTaken = { ids: new Set<string>(), slugs: new Set<string>() };
  const shared = {
    _type: "event",
    title: "Winter Blues Weekend",
    visibility: { _type: "visibility", audience: "everyone" },
    zeffyCampaign: { _type: "zeffyCampaign", campaignId: CAMPAIGN, url: weekend.url },
    body: [
      {
        _type: "block",
        _key: "zeffy-0",
        style: "normal",
        markDefs: [],
        children: [
          { _type: "span", _key: "zeffy-0-text", text: "Two nights of Ozarks blues.", marks: [] },
        ],
      },
    ],
  };

  it("makes a draft for each date, named by its date and time on the Society's calendar", () => {
    // The evenings are January 16 and 17 in Fayetteville, the 17th and 18th in UTC.
    expect(eventDrafts(weekend, nothingTaken)).toEqual([
      {
        ...shared,
        _id: `drafts.zeffy-${CAMPAIGN}-1800147600`,
        slug: { _type: "slug", current: "winter-blues-weekend-2027-01-16" },
        start: "2027-01-17T01:00:00.000Z",
        recurrence: none,
      },
      {
        ...shared,
        _id: `drafts.zeffy-${CAMPAIGN}-1800234000`,
        slug: { _type: "slug", current: "winter-blues-weekend-2027-01-17" },
        start: "2027-01-18T01:00:00.000Z",
        recurrence: none,
      },
    ]);
  });

  it("names two showings on one day by their times as well", () => {
    // 2 PM and 7 PM on January 16; the late one is January 17 in UTC.
    const drafts = eventDrafts(
      sale({ dates: ["2027-01-16T20:00:00.000Z", "2027-01-17T01:00:00.000Z"] }),
      nothingTaken,
    );
    expect(drafts.map((draft) => draft.slug.current)).toEqual([
      "winter-blues-weekend-2027-01-16-1400",
      "winter-blues-weekend-2027-01-16-1900",
    ]);
  });

  it("makes one draft for one date or a repeat, under the ticket sale's own ID", () => {
    const [single] = eventDrafts(sale({ dates: ["2027-01-15T03:00:00.000Z"] }), nothingTaken);
    expect(single).toEqual({
      ...shared,
      _id: `drafts.zeffy-${CAMPAIGN}`,
      slug: { _type: "slug", current: "winter-blues-weekend" },
      start: "2027-01-15T03:00:00.000Z",
      recurrence: none,
    });
    expect(eventDrafts(sale({ dates: THURSDAYS }), nothingTaken)).toEqual([
      {
        ...shared,
        _id: `drafts.zeffy-${CAMPAIGN}`,
        slug: { _type: "slug", current: "winter-blues-weekend" },
        start: THURSDAYS[0],
        recurrence: { frequency: "weekly", until: "2027-03-18" },
      },
    ]);
  });

  it("leaves out the date and the description when Zeffy has none", () => {
    const [draft] = eventDrafts(sale({ dates: [], description: "" }), nothingTaken);
    expect(draft).not.toHaveProperty("start");
    expect(draft).not.toHaveProperty("body");
    expect(draft).toMatchObject({ _id: `drafts.zeffy-${CAMPAIGN}`, recurrence: none });
  });

  it("takes the date's web address when the title's is taken, and keeps it when both are", () => {
    // 9 PM on January 14 in Fayetteville is January 15 in UTC.
    const single = sale({ dates: ["2027-01-15T03:00:00.000Z"] });
    const slug = (slugs: string[]) =>
      eventDrafts(single, { ids: new Set(), slugs: new Set(slugs) })[0].slug.current;
    expect(slug(["winter-blues-weekend"])).toBe("winter-blues-weekend-2027-01-14");
    expect(slug(["winter-blues-weekend", "winter-blues-weekend-2027-01-14"])).toBe(
      "winter-blues-weekend-2027-01-14",
    );
  });

  it("gives a random ending to an ID a document has, published or draft", () => {
    const suffix = vi.fn(() => "x7k2qp");
    for (const id of [`zeffy-${CAMPAIGN}`, `drafts.zeffy-${CAMPAIGN}`]) {
      const [draft] = eventDrafts(
        sale({ dates: [] }),
        { ids: new Set([id]), slugs: new Set() },
        suffix,
      );
      expect(draft._id).toBe(`drafts.zeffy-${CAMPAIGN}-x7k2qp`);
    }
    expect(randomSuffix()).toMatch(/^[a-z0-9]{6}$/);
  });
});

describe("namesToLookUp", () => {
  it("lists every ID, published and draft, and web address the import may want", () => {
    expect(namesToLookUp([weekend, sale({ id: "c2", dates: [THURSDAYS[0]] })])).toEqual({
      ids: [
        `zeffy-${CAMPAIGN}-1800147600`,
        `drafts.zeffy-${CAMPAIGN}-1800147600`,
        `zeffy-${CAMPAIGN}-1800234000`,
        `drafts.zeffy-${CAMPAIGN}-1800234000`,
        "zeffy-c2",
        "drafts.zeffy-c2",
      ],
      slugs: [
        "winter-blues-weekend-2027-01-16",
        "winter-blues-weekend-2027-01-17",
        "winter-blues-weekend",
        "winter-blues-weekend-2027-02-25",
      ],
    });
  });
});

describe("importTicketSales", () => {
  /**
   * A stand-in for the Studio's Sanity client over a dataset of its own: queries run on groq-js,
   * Sanity's own GROQ engine, and createMissing creates each document whose ID isn't there yet.
   */
  function sanityStandIn(documents: Record<string, unknown>[] = []) {
    const dataset = [...documents];
    const queries: Record<string, unknown>[] = [];
    const client: ImportClient = {
      async query(query, params) {
        queries.push(params);
        return (await evaluate(parse(query), { dataset, params })).get();
      },
      async createMissing(drafts) {
        const created: string[] = [];
        for (const draft of drafts) {
          if (dataset.some((document) => document._id === draft._id)) continue;
          dataset.push(structuredClone(draft));
          created.push(draft._id);
        }
        return created;
      },
    };
    return { dataset, client, queries };
  }

  const ids = (dataset: Record<string, unknown>[]) =>
    dataset.map((document) => document._id).sort();
  const repeating = sale({
    id: "campaign-thursdays",
    title: "Thursday Blues Jam",
    url: "https://www.zeffy.com/en-US/ticketing/thursday-blues-jam",
    dates: THURSDAYS,
  });

  it("creates the drafts, and nothing the second time, even from a list made before", async () => {
    const { dataset, client } = sanityStandIn();
    const first = await importTicketSales([weekend, repeating], client);
    expect(first.skipped).toEqual([]);
    expect(first.imported.map(({ sale, drafts }) => [sale.id, drafts.map((d) => d._id)])).toEqual([
      [CAMPAIGN, [`drafts.zeffy-${CAMPAIGN}-1800147600`, `drafts.zeffy-${CAMPAIGN}-1800234000`]],
      ["campaign-thursdays", ["drafts.zeffy-campaign-thursdays"]],
    ]);
    expect(ids(dataset)).toEqual([
      `drafts.zeffy-${CAMPAIGN}-1800147600`,
      `drafts.zeffy-${CAMPAIGN}-1800234000`,
      "drafts.zeffy-campaign-thursdays",
    ]);
    // Only drafts: nothing is published.
    expect(dataset.every((document) => String(document._id).startsWith("drafts."))).toBe(true);

    const again = await importTicketSales([weekend, repeating], client);
    expect(again).toEqual({ imported: [], skipped: [weekend, repeating] });
    expect(dataset).toHaveLength(3);
  });

  it("makes nothing for a ticket sale an event links to by now, draft or published", async () => {
    const { dataset, client } = sanityStandIn([
      { _id: "drafts.mine", _type: "event", zeffyCampaign: { campaignId: CAMPAIGN } },
      { _id: "theirs", _type: "event", zeffyCampaign: { url: repeating.url } },
    ]);
    expect(await importTicketSales([weekend, repeating], client)).toEqual({
      imported: [],
      skipped: [weekend, repeating],
    });
    expect(ids(dataset)).toEqual(["drafts.mine", "theirs"]);
  });

  it("creates each event once when two editors import at the same moment", async () => {
    const { dataset, client } = sanityStandIn();
    // Both editors' checks find nothing, and only then do both create.
    let release = () => {};
    const bothChecked = new Promise<void>((resolve) => (release = resolve));
    let checks = 0;
    const racing: ImportClient = {
      ...client,
      async query(query, params) {
        const answer = await client.query(query, params);
        if (++checks === 2) release();
        await bothChecked;
        return answer;
      },
    };
    const [one, two] = await Promise.all([
      importTicketSales([weekend], racing),
      importTicketSales([weekend], racing),
    ]);
    expect(checks).toBe(2);
    expect(ids(dataset)).toEqual([
      `drafts.zeffy-${CAMPAIGN}-1800147600`,
      `drafts.zeffy-${CAMPAIGN}-1800234000`,
    ]);
    expect([one.imported.length, two.imported.length].sort()).toEqual([0, 1]);
    expect([...one.skipped, ...two.skipped]).toEqual([weekend]);
  });

  it("never writes over an event that has the ticket sale's ID but no longer links to it", async () => {
    const unlinked = { _id: "zeffy-campaign-thursdays", _type: "event", title: "Venue added" };
    const { dataset, client } = sanityStandIn([unlinked]);
    const result = await importTicketSales([repeating], client, () => "q1w2e3");
    expect(result.imported[0].drafts.map((draft) => draft._id)).toEqual([
      "drafts.zeffy-campaign-thursdays-q1w2e3",
    ]);
    expect(dataset[0]).toEqual(unlinked);
    expect(ids(dataset)).toEqual([
      "drafts.zeffy-campaign-thursdays-q1w2e3",
      "zeffy-campaign-thursdays",
    ]);
  });

  it("looks up the IDs and web addresses it wants, and keeps two new events' apart", async () => {
    const { dataset, client, queries } = sanityStandIn();
    const twin = sale({
      ...repeating,
      id: "campaign-twin",
      url: "https://www.zeffy.com/en-US/ticketing/twin",
      dates: [THURSDAYS[1]],
    });
    await importTicketSales([repeating, twin], client);
    expect(queries).toEqual([namesToLookUp([repeating, twin])]);
    const slugs = Object.fromEntries(
      dataset.map((document) => [document._id, (document.slug as { current: string }).current]),
    );
    expect(slugs).toEqual({
      "drafts.zeffy-campaign-thursdays": "thursday-blues-jam",
      // The first event took the title's: the second takes its date's.
      "drafts.zeffy-campaign-twin": "thursday-blues-jam-2027-03-04",
    });
  });

  it("runs the check as one query that reads links, IDs and web addresses", async () => {
    const dataset = [
      {
        _id: "drafts.zeffy-c2",
        _type: "event",
        slug: { current: "a" },
        zeffyCampaign: { campaignId: "c9" },
      },
      { _id: "zeffy-c3", _type: "page", slug: { current: "b" } },
    ];
    const params = { ids: ["drafts.zeffy-c2", "zeffy-c3", "zeffy-c4"], slugs: ["a", "b"] };
    expect(await (await evaluate(parse(IMPORT_CHECK_QUERY), { dataset, params })).get()).toEqual({
      links: [{ campaignId: "c9", url: null }],
      ids: ["drafts.zeffy-c2", "zeffy-c3"],
      // Only events' web addresses: pages have their own.
      slugs: ["a"],
    });
  });

  it("creates nothing when the Studio can't look up the dataset", async () => {
    const createMissing = vi.fn();
    const client: ImportClient = {
      query: async () => {
        throw new Error("Network error");
      },
      createMissing,
    };
    await expect(importTicketSales([weekend], client)).rejects.toThrow("Network error");
    expect(createMissing).not.toHaveBeenCalled();
  });
});
