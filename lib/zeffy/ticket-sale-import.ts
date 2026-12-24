// Importing the Society's ticket sales on Zeffy as draft events (backlog Z-2, decision 0007): what
// the Content Studio's Import from Zeffy tool (sanity/components/zeffy-import-tool.tsx) gets from
// GET /api/zeffy/campaigns/import, which ticket sales no event links to yet, and the draft events it
// makes of the ones an editor picks. The editor then adds the venue and the category, and
// publishes: nothing here publishes anything.
//
// How a ticket sale's dates become events. An event on the site has one start and may repeat every
// week or every month (lib/events/occurrences.ts), so:
// - one date on Zeffy: one event, on that date;
// - several dates that a weekly or monthly repeat gives exactly, as the calendar works it out: one
//   event that repeats, from the first date to the last;
// - several other dates: one event for each date;
// - no date on Zeffy: one event without a date, for the editor to fill in.
//
// Running the import again makes no second event. A ticket sale that an event links to, by its
// campaign code or its web address, drafts included, isn't offered or imported again. And each
// event the import makes has an ID worked out from the ticket sale (zeffy-<campaign code>, plus the
// date's time for one of several dates), created only if no document has it yet.
//
// No server code: the Studio runs this in the browser.
import { occurrencesBetween, readSchedule } from "@/lib/events/occurrences";
import { dateInSocietyTimeZone, formatSocietyDate, societyWallClock } from "@/lib/society-time";
import type { TicketSale } from "./ticket-sale-link";

/** Where the Studio's import gets the ticket sales. */
export const TICKET_SALES_IMPORT_PATH = "/api/zeffy/campaigns/import";

/** A ticket sale as the import gets it: as the picker lists it, with its description on Zeffy. */
export type ImportableTicketSale = TicketSale & {
  /** The ticket sale's description on Zeffy, as plain text or HTML. Empty when it has none. */
  description: string;
};

/** The route's answer when it has the list (200): every ticket sale, the newest campaign first. */
export type TicketSalesImportList = { sales: ImportableTicketSale[] };

// --- Which ticket sales are linked ---------------------------------------------------------------

/** An event's Zeffy ticket sale field, as the import reads it (any value, as stored). */
export type EventLink = { campaignId?: unknown; url?: unknown };

/**
 * Every event's Zeffy ticket sale field. With the raw perspective, as the import runs it, that's
 * drafts and copies in content releases too.
 */
export const EVENT_LINKS_QUERY =
  '*[_type == "event" && defined(zeffyCampaign)]{ "campaignId": zeffyCampaign.campaignId, "url": zeffyCampaign.url }';

/** The ticket sales that no event links to, by campaign code or by the same web address. */
export function unlinkedTicketSales<Sale extends TicketSale>(
  sales: readonly Sale[],
  links: readonly EventLink[],
): Sale[] {
  const codes = new Set<unknown>(links.map((link) => link.campaignId));
  const urls = new Set<unknown>(links.map((link) => link.url));
  return sales.filter((sale) => !codes.has(sale.id) && !urls.has(sale.url));
}

// --- Dates ---------------------------------------------------------------------------------------

/** How an imported event repeats, as the event's Repeats field stores it. */
export type ImportedRecurrence =
  { frequency: "none" } | { frequency: "weekly" | "monthly"; until: string };

/** One event the import makes of a ticket sale: its start (null: no date on Zeffy) and repeat. */
export type ImportedEventDate = { start: string | null; recurrence: ImportedRecurrence };

const DOES_NOT_REPEAT = { frequency: "none" } as const;

/**
 * The events a ticket sale's dates (ISO 8601 instants, as the list gives them) become: see the top
 * of this file. The same start given twice counts once.
 */
export function eventDatesFor(dates: readonly string[]): ImportedEventDate[] {
  const starts = [...new Set(dates.map((date) => new Date(date).getTime()))]
    .filter((time) => Number.isFinite(time))
    .sort((a, b) => a - b);
  if (starts.length === 0) return [{ start: null, recurrence: DOES_NOT_REPEAT }];
  const iso = starts.map((time) => new Date(time).toISOString());
  const repeat = starts.length > 1 ? repeatGiving(starts) : null;
  if (repeat) return [{ start: iso[0], recurrence: repeat }];
  return iso.map((start) => ({ start, recurrence: DOES_NOT_REPEAT }));
}

/** The weekly or monthly repeat whose dates are exactly `starts` (earliest first), if one is. */
function repeatGiving(starts: number[]): ImportedRecurrence | null {
  const first = new Date(starts[0]);
  const last = new Date(starts[starts.length - 1]);
  const until = dateInSocietyTimeZone(last);
  if (until === undefined) return null;
  for (const frequency of ["weekly", "monthly"] as const) {
    const schedule = readSchedule(first.toISOString(), { frequency, until });
    if (!schedule) continue;
    // Every date the repeat gives from the first date to the last, both included.
    const given = occurrencesBetween(schedule, first, new Date(last.getTime() + 1));
    if (given.length === starts.length && given.every((date, i) => date.getTime() === starts[i])) {
      return { frequency, until };
    }
  }
  return null;
}

/** What the import makes of a ticket sale, as the Studio's list says it. */
export function importSummary(dates: readonly string[]): string {
  const events = eventDatesFor(dates);
  const [{ start, recurrence }] = events;
  if (start === null) return "Makes 1 draft event without a date: Zeffy has none.";
  if (events.length > 1) return `Makes ${events.length} draft events, one for each date.`;
  if (recurrence.frequency === "none") return "Makes 1 draft event.";
  const every = recurrence.frequency === "weekly" ? "every week" : "every month";
  return `Makes 1 draft event that repeats ${every} until ${formatSocietyDate(lastDayInstant(recurrence.until))}.`;
}

/** Noon UTC on a YYYY-MM-DD date: the same date in Central Time, to format it. */
function lastDayInstant(date: string): Date {
  return new Date(`${date}T12:00:00Z`);
}

// --- Description ---------------------------------------------------------------------------------

/** A paragraph or list item of an imported description, as rich text fields store it. */
export type DescriptionBlock = {
  _type: "block";
  _key: string;
  style: "normal";
  listItem?: "bullet" | "number";
  level?: 1;
  markDefs: never[];
  children: { _type: "span"; _key: string; text: string; marks: never[] }[];
};

type Paragraph = { text: string; listItem?: "bullet" | "number" };

/** An HTML tag, which says a description is HTML rather than plain text. */
const HTML_TAG = /<\/?[a-z][a-z0-9-]*(?:\s[^>]*)?\/?>/i;

/**
 * A ticket sale's description as the event's Description: its paragraphs, plain text only (no
 * bold or links). Zeffy's descriptions may be plain text, where a blank line ends a paragraph, or
 * HTML, where paragraphs, headings and list items each become a paragraph and line breaks stay.
 */
export function descriptionBlocks(description: string): DescriptionBlock[] {
  const paragraphs = HTML_TAG.test(description)
    ? htmlParagraphs(description)
    : textParagraphs(description);
  return paragraphs.map(({ text, listItem }, index) => ({
    _type: "block",
    _key: `zeffy-${index}`,
    style: "normal",
    ...(listItem ? { listItem, level: 1 as const } : {}),
    markDefs: [],
    children: [{ _type: "span", _key: `zeffy-${index}-text`, text, marks: [] }],
  }));
}

function textParagraphs(text: string): Paragraph[] {
  return text
    .replace(/\r\n?/g, "\n")
    .split(/\n[ \t]*\n/)
    .map((paragraph) => tidyLines(paragraph))
    .filter((paragraph) => paragraph !== "")
    .map((paragraph) => ({ text: paragraph }));
}

/** Each line's spaces collapsed and trimmed, and empty lines at either end dropped. */
function tidyLines(text: string): string {
  return text
    .split("\n")
    .map((line) => line.replace(/[^\S\n]+/g, " ").trim())
    .join("\n")
    .replace(/^\n+|\n+$/g, "");
}

/** Elements that start and end a paragraph of their own. */
const BLOCK_ELEMENTS = new Set([
  "ADDRESS",
  "ARTICLE",
  "ASIDE",
  "BLOCKQUOTE",
  "DD",
  "DIV",
  "DL",
  "DT",
  "FIGCAPTION",
  "FIGURE",
  "FOOTER",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "HEADER",
  "HR",
  "LI",
  "MAIN",
  "NAV",
  "OL",
  "P",
  "PRE",
  "SECTION",
  "TABLE",
  "TR",
  "UL",
]);

/** Elements whose text never shows on a page. */
const HIDDEN_ELEMENTS = new Set(["SCRIPT", "STYLE", "TEMPLATE", "NOSCRIPT", "TITLE", "HEAD"]);

const ELEMENT_NODE = 1;
const TEXT_NODE = 3;

/**
 * The paragraphs of an HTML description. DOMParser's document is inert: it runs no script and
 * loads nothing, and only its text is kept.
 */
function htmlParagraphs(html: string): Paragraph[] {
  const body = new DOMParser().parseFromString(html, "text/html").body;
  const paragraphs: Paragraph[] = [];
  let text = "";
  let listItem: Paragraph["listItem"];

  const endParagraph = () => {
    const tidy = tidyLines(text);
    if (tidy !== "") paragraphs.push(listItem ? { text: tidy, listItem } : { text: tidy });
    text = "";
    listItem = undefined;
  };
  const visit = (node: Node, list: Paragraph["listItem"]) => {
    if (node.nodeType === TEXT_NODE) {
      // HTML shows any run of white space as one space.
      text += (node.textContent ?? "").replace(/\s+/g, " ");
      return;
    }
    if (node.nodeType !== ELEMENT_NODE) return;
    const { tagName } = node as Element;
    if (HIDDEN_ELEMENTS.has(tagName)) return;
    if (tagName === "BR") {
      text += "\n";
      return;
    }
    const block = BLOCK_ELEMENTS.has(tagName);
    if (block) endParagraph();
    if (tagName === "LI") listItem = list ?? "bullet";
    const inner = tagName === "UL" ? "bullet" : tagName === "OL" ? "number" : list;
    node.childNodes.forEach((child) => visit(child, inner));
    if (block) endParagraph();
  };
  visit(body, undefined);
  endParagraph();
  return paragraphs;
}

// --- Draft events --------------------------------------------------------------------------------

/** A draft event as the import creates it (sanity/schemas/documents/event.ts). */
export type ImportedEventDraft = {
  /** drafts.<the event's ID>: a draft, never published by the import. */
  _id: string;
  _type: "event";
  title: string;
  slug: { _type: "slug"; current: string };
  /** Missing when Zeffy has no date. */
  start?: string;
  recurrence: ImportedRecurrence;
  /** Everyone, as for a new event in the Studio. */
  visibility: { _type: "visibility"; audience: "everyone" };
  zeffyCampaign: { _type: "zeffyCampaign"; campaignId: string; url: string };
  /** Missing when the ticket sale has no description. */
  body?: DescriptionBlock[];
};

/** What the dataset has already: document IDs (drafts' with their prefix) and event web addresses. */
export type TakenNames = { ids: ReadonlySet<string>; slugs: ReadonlySet<string> };

/** The ID and web addresses the import would like for one event, the first it can have first. */
type WantedNames = { id: string; slugs: string[] };

const DRAFTS = "drafts.";

/** Room for a web address, as the Studio's Generate button leaves (the slug field's maxLength). */
const SLUG_LENGTH = 96;

/**
 * A web address made from a title, as the Studio's Generate button makes it (scripts/fixtures
 * slugFromTitle): "Members' Jam & Social" gives "members-jam-and-social". Accents are dropped, so
 * "Café Blues" gives "cafe-blues". `suffix` goes at the end, after a hyphen.
 */
export function slugFor(title: string, suffix = ""): string {
  const ending = suffix === "" ? "" : `-${suffix}`;
  const words = title
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['\p{Pi}\p{Pf}]/gu, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+/, "")
    .slice(0, SLUG_LENGTH - ending.length)
    .replace(/-+$/, "");
  return `${words || "event"}${ending}`;
}

/** The names each of a ticket sale's events would like, in the order of eventDatesFor. */
function wantedNames(sale: TicketSale): WantedNames[] {
  const dates = eventDatesFor(sale.dates);
  const base = `zeffy-${sale.id}`;
  if (dates.length === 1) {
    const [{ start }] = dates;
    const day = start === null ? undefined : dateInSocietyTimeZone(start);
    return [
      {
        id: base,
        slugs: day ? [slugFor(sale.title), slugFor(sale.title, day)] : [slugFor(sale.title)],
      },
    ];
  }
  // One event per date (each has a start): each web address names its date, and its time too
  // when two share a day.
  const instants = dates.map(({ start }) => new Date(start ?? 0));
  const days = instants.map((instant) => dateInSocietyTimeZone(instant) ?? "");
  return instants.map((instant, index) => {
    const day = days[index];
    const shared = days.indexOf(day) !== days.lastIndexOf(day);
    const { hour, minute } = societyWallClock(instant);
    const time = `${String(hour).padStart(2, "0")}${String(minute).padStart(2, "0")}`;
    return {
      id: `${base}-${Math.floor(instant.getTime() / 1000)}`,
      slugs: [slugFor(sale.title, shared ? `${day}-${time}` : day)],
    };
  });
}

/** Every ID (published and draft) and web address the import may want for `sales`, to look up. */
export function namesToLookUp(sales: readonly TicketSale[]): { ids: string[]; slugs: string[] } {
  const wanted = sales.flatMap(wantedNames);
  return {
    ids: wanted.flatMap(({ id }) => [id, `${DRAFTS}${id}`]),
    slugs: [...new Set(wanted.flatMap(({ slugs }) => slugs))],
  };
}

/** Six random lowercase letters and digits. */
export function randomSuffix(): string {
  const values = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(values, (value) => "abcdefghijklmnopqrstuvwxyz0123456789"[value % 36]).join("");
}

/**
 * The draft events for a ticket sale. Each takes the first ID and web address it wants that the
 * dataset doesn't have yet. An ID that's taken (by an event made from this ticket sale before,
 * whose link was since removed) gets a random ending instead. When every web address it wants is
 * taken, it keeps the last one, and the Studio tells the editor to change it.
 */
export function eventDrafts(
  sale: ImportableTicketSale,
  taken: TakenNames,
  suffix: () => string = randomSuffix,
): ImportedEventDraft[] {
  const body = descriptionBlocks(sale.description);
  const names = wantedNames(sale);
  return eventDatesFor(sale.dates).map(({ start, recurrence }, index) => {
    const { id, slugs } = names[index];
    const idTaken = taken.ids.has(id) || taken.ids.has(`${DRAFTS}${id}`);
    const slug = slugs.find((wanted) => !taken.slugs.has(wanted)) ?? slugs[slugs.length - 1];
    return {
      _id: `${DRAFTS}${idTaken ? `${id}-${suffix()}` : id}`,
      _type: "event",
      title: sale.title,
      slug: { _type: "slug", current: slug },
      ...(start === null ? {} : { start }),
      recurrence,
      visibility: { _type: "visibility", audience: "everyone" },
      zeffyCampaign: { _type: "zeffyCampaign", campaignId: sale.id, url: sale.url },
      ...(body.length > 0 ? { body } : {}),
    };
  });
}

// --- The import ----------------------------------------------------------------------------------

/**
 * What the import looks up right before it creates anything: every event's link, and which of the
 * IDs and web addresses it wants are taken. Run with the raw perspective, for drafts too.
 */
export const IMPORT_CHECK_QUERY = `{
  "links": ${EVENT_LINKS_QUERY},
  "ids": *[_id in $ids]._id,
  "slugs": *[_type == "event" && slug.current in $slugs].slug.current
}`;

/** What the import needs from the Studio's Sanity client, with the editor's own Sanity rights. */
export type ImportClient = {
  /** Runs a GROQ query over every document, drafts included (the raw perspective). */
  query: (query: string, params: Record<string, unknown>) => Promise<unknown>;
  /**
   * Creates each document that no document's ID matches yet, all or none, in one transaction.
   * Resolves to the IDs it created.
   */
  createMissing: (documents: ImportedEventDraft[]) => Promise<string[]>;
};

export type ImportResult = {
  /** The ticket sales imported, each with the draft events made of it. */
  imported: { sale: ImportableTicketSale; drafts: ImportedEventDraft[] }[];
  /**
   * The ticket sales nothing was made for: an event links to them by now, or another editor's
   * import made their events a moment before.
   */
  skipped: ImportableTicketSale[];
};

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];
}

/**
 * Makes draft events of the ticket sales an editor picked. Throws when the Studio can't look up
 * or save the documents; the transaction then created nothing.
 */
export async function importTicketSales(
  sales: readonly ImportableTicketSale[],
  client: ImportClient,
  suffix: () => string = randomSuffix,
): Promise<ImportResult> {
  const found = ((await client.query(IMPORT_CHECK_QUERY, namesToLookUp(sales))) ?? {}) as {
    links?: unknown;
    ids?: unknown;
    slugs?: unknown;
  };
  const links = Array.isArray(found.links) ? (found.links as EventLink[]) : [];
  const unlinked = new Set(unlinkedTicketSales(sales, links));
  const ids = new Set(strings(found.ids));
  const slugs = new Set(strings(found.slugs));

  const planned: { sale: ImportableTicketSale; drafts: ImportedEventDraft[] }[] = [];
  const skipped: ImportableTicketSale[] = [];
  for (const sale of sales) {
    if (!unlinked.has(sale)) {
      skipped.push(sale);
      continue;
    }
    const drafts = eventDrafts(sale, { ids, slugs }, suffix);
    // The next ticket sale's events mustn't take these web addresses either.
    for (const draft of drafts) slugs.add(draft.slug.current);
    planned.push({ sale, drafts });
  }
  if (planned.length === 0) return { imported: [], skipped };

  const created = new Set(await client.createMissing(planned.flatMap(({ drafts }) => drafts)));
  const imported: ImportResult["imported"] = [];
  for (const { sale, drafts } of planned) {
    const made = drafts.filter((draft) => created.has(draft._id));
    if (made.length > 0) imported.push({ sale, drafts: made });
    else skipped.push(sale);
  }
  return { imported, skipped };
}
