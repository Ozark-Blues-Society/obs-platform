// The Content Studio's Import from Zeffy tool (backlog Z-2): the Society's ticket sales on Zeffy
// that no event links to yet, to make draft events of. The editor ticks the ones to import and
// selects Create draft events. Each draft gets the ticket sale's title, description, dates and link
// (lib/zeffy/ticket-sale-import.ts, which also says how several dates become events). The editor
// then adds the venue and the category, and publishes: nothing is published here.
//
// The list comes from the website (app/api/zeffy/campaigns/import/route.ts), which asks Zeffy with
// the site's API key and gives the list only to editors and administrators, by their website
// sign-in: the Studio is on the same site, so the browser sends that sign-in along. The events are
// read and created with the editor's own Sanity sign-in, like every other change in the Studio:
// Sanity checks the editor's own rights, and the import needs no write token on the server.
//
// With the keyboard: one status region, there from the first render, reads out the loading, list,
// problem and import texts. When the control the editor used goes away (Try again), or can't be
// used for now (Create draft events while it works), focus moves to what took its place, and after
// an import to the sentence that says what it made.
import {
  Box,
  Button,
  Card,
  Checkbox,
  Container,
  Flex,
  Heading,
  Spinner,
  Stack,
  Text,
} from "@sanity/ui";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type CSSProperties,
  type ReactNode,
} from "react";
import { useClient, type Tool } from "sanity";
import { IntentLink } from "sanity/router";
import { formatSocietyDate } from "@/lib/society-time";
import {
  EVENT_LINKS_QUERY,
  TICKET_SALES_IMPORT_PATH,
  importSummary,
  importTicketSales,
  unlinkedTicketSales,
  type EventLink,
  type ImportClient,
  type ImportResult,
  type ImportableTicketSale,
  type ImportedEventDraft,
  type TicketSalesImportList,
} from "@/lib/zeffy/ticket-sale-import";
import {
  ticketSaleDatesText,
  type TicketSalesError,
  type TicketSalesProblem,
} from "@/lib/zeffy/ticket-sale-link";
import { apiVersion } from "@/sanity/env";

/**
 * Why there's no list: the website route's reasons, no proper answer from it ("unavailable"), or
 * the Studio couldn't read which ticket sales events link to ("studio").
 */
export type ImportProblem = TicketSalesProblem | "unavailable" | "studio";

/** The website's answer: the ticket sales, or why there are none. */
export type ImportLoadResult = TicketSalesImportList | { problem: ImportProblem };

const PROBLEMS: readonly TicketSalesProblem[] = [
  "sign-in",
  "not-editor",
  "bad-request",
  "not-connected",
  "unreachable",
  "busy",
];

function isImportList(body: unknown): body is TicketSalesImportList {
  const sales = (body as Partial<TicketSalesImportList> | null)?.sales;
  return (
    Array.isArray(sales) &&
    sales.every(
      (sale: Partial<ImportableTicketSale> | null) =>
        typeof sale?.id === "string" &&
        typeof sale.title === "string" &&
        typeof sale.url === "string" &&
        typeof sale.description === "string" &&
        Array.isArray(sale.dates),
    )
  );
}

function isProblem(body: unknown): body is TicketSalesError {
  const problem = (body as Partial<TicketSalesError> | null)?.problem;
  return typeof problem === "string" && (PROBLEMS as readonly string[]).includes(problem);
}

/** Asks the website for the ticket sales. Rejects only when `signal` aborts it. */
export async function loadImportableTicketSales(signal: AbortSignal): Promise<ImportLoadResult> {
  try {
    const response = await fetch(TICKET_SALES_IMPORT_PATH, {
      headers: { accept: "application/json" },
      credentials: "same-origin",
      cache: "no-store",
      signal,
    });
    const body: unknown = await response.json().catch(() => null);
    if (response.ok && isImportList(body)) return { sales: body.sales };
    if (isProblem(body)) return { problem: body.problem };
  } catch (error) {
    if (signal.aborted) throw error;
  }
  return { problem: "unavailable" };
}

/** What the tool says when there's no list. */
export const IMPORT_PROBLEM_MESSAGES: Record<ImportProblem, string> = {
  "sign-in":
    "To import the Society's ticket sales from Zeffy, sign in to the website with your editor account, in this browser, then select Try again.",
  "not-editor":
    "Importing from Zeffy is for website accounts with the Editor role, and yours doesn't have it. An administrator can give it to you.",
  "not-connected":
    "Zeffy isn't connected to the website yet, so there are no ticket sales to import. Make the event yourself under Events.",
  unreachable:
    "The website couldn't get the ticket sales from Zeffy: Zeffy didn't answer, or refused. Try again in a few minutes.",
  busy: "Zeffy is busy right now. Try again in a minute.",
  "bad-request": "The ticket sales aren't available right now. Try again in a minute.",
  unavailable: "The ticket sales aren't available right now. Try again in a minute.",
  studio:
    "The Studio couldn't check which ticket sales your events already link to. Try again in a minute.",
};

const LOADING_TEXT = "Getting the ticket sales from Zeffy…";
const IMPORTING_TEXT = "Creating the draft events…";

/** What the status region says about the list. */
function listStatusText(unlinked: number, total: number): string {
  if (total === 0) {
    return "There are no ticket sales on Zeffy to import. Set up the ticket sale on Zeffy first, then select Refresh.";
  }
  if (unlinked === 0) {
    return "Every ticket sale on Zeffy has an event that links to it, so there's nothing to import. A ticket sale you've just set up on Zeffy can take a minute to show up: select Refresh.";
  }
  return `${unlinked} ${unlinked === 1 ? "ticket sale" : "ticket sales"} on Zeffy that no event links to yet.`;
}

/** A draft as the result names it: its title and date, which tell several drafts apart. */
export function draftName(draft: ImportedEventDraft): string {
  if (!draft.start) return `${draft.title}, no date yet`;
  const date = formatSocietyDate(draft.start);
  const { recurrence } = draft;
  if (recurrence.frequency === "none") return `${draft.title}, ${date}`;
  return `${draft.title}, from ${date}, every ${recurrence.frequency === "weekly" ? "week" : "month"}`;
}

/**
 * Room around text that focus can go to: @sanity/ui trims Text's box to its capital letters, so
 * the Box around the text takes focus instead, padded clear of them (as in the Z-1 picker).
 */
const FOCUS_ROOM: CSSProperties = { padding: "4px 0", margin: "-4px 0" };

/** Whether focus is still on `control`, or fell to the page, so moving it takes it from nothing. */
function focusIsFree(control: Element): boolean {
  const active = document.activeElement;
  return active === null || active === document.body || active === control;
}

/** A link that opens a draft event in the Studio's editor. */
export type DraftLinkProps = { id: string; children: ReactNode };

function StudioDraftLink({ id, children }: DraftLinkProps) {
  return (
    <IntentLink intent="edit" params={{ id, type: "event" }}>
      {children}
    </IntentLink>
  );
}

type Loaded = { problem: ImportProblem } | { sales: ImportableTicketSale[]; links: EventLink[] };

type Outcome = { result: ImportResult } | { failed: true };

export function TicketSaleImport({
  client,
  load = loadImportableTicketSales,
  DraftLink = StudioDraftLink,
}: {
  /** Reads and creates events with the editor's Sanity sign-in. */
  client: ImportClient;
  /** Tests pass a stand-in for the website. */
  load?: (signal: AbortSignal) => Promise<ImportLoadResult>;
  /** Tests pass a plain link: the Studio's needs its router. */
  DraftLink?: ComponentType<DraftLinkProps>;
}) {
  // Try again and Refresh ask once more.
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<{ attempt: number; value: Loaded } | null>(null);
  // The ticket sales ticked, by campaign code.
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [importing, setImporting] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  // Ticket sales imported (or found linked) since the list was loaded: events link to them now.
  const [done, setDone] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    Promise.all([
      load(signal),
      client.query(EVENT_LINKS_QUERY, {}).then(
        (links) => (Array.isArray(links) ? (links as EventLink[]) : []),
        (error: unknown) => {
          console.error("Reading the events' Zeffy ticket sales failed:", error);
          return null;
        },
      ),
    ]).then(
      ([answer, links]) => {
        if (signal.aborted) return;
        const value: Loaded =
          "problem" in answer
            ? answer
            : links === null
              ? { problem: "studio" }
              : { sales: answer.sales, links };
        setLoaded({ attempt, value });
        setDone(new Set());
      },
      () => {
        // Aborted: a newer request replaced this one.
      },
    );
    return () => controller.abort();
  }, [load, client, attempt]);

  // The last answer stays on screen while the next one loads, and so do its buttons.
  const value = loaded?.value ?? null;
  const loading = loaded?.attempt !== attempt;
  const problem = value && "problem" in value ? value.problem : null;
  const total = value && "sales" in value ? value.sales.length : 0;
  const sales = useMemo(
    () =>
      value && "sales" in value
        ? unlinkedTicketSales(value.sales, value.links).filter((sale) => !done.has(sale.id))
        : [],
    [value, done],
  );
  const chosen = sales.filter((sale) => picked.has(sale.id));
  const statusText = importing
    ? IMPORTING_TEXT
    : loading
      ? LOADING_TEXT
      : problem
        ? IMPORT_PROBLEM_MESSAGES[problem]
        : listStatusText(sales.length, total);

  const root = useRef<HTMLDivElement>(null);
  const status = useRef<HTMLDivElement>(null);
  const outcomeSentence = useRef<HTMLDivElement>(null);
  const listElement = useRef<HTMLUListElement>(null);
  const tryAgainButton = useRef<HTMLButtonElement>(null);
  const refreshButton = useRef<HTMLButtonElement>(null);
  // The control the editor asked for the next answer with, if it had focus.
  const askedWith = useRef<Element | null>(null);
  // The control the editor started the import with, until its outcome is on screen.
  const importedWith = useRef<{ control: Element | null } | null>(null);

  /** The focused element, when it's in the tool: the control the editor is using. */
  const focusedControl = () => {
    const active = document.activeElement;
    return active && root.current?.contains(active) ? active : null;
  };
  // The last import's outcome stays: its drafts are still there, whatever the list says now.
  const askAgain = () => {
    askedWith.current = focusedControl();
    setAttempt((count) => count + 1);
  };

  // Once the answer is in: if the control the editor used is gone (Try again), or can't be used
  // again, focus goes to what took its place. Never on the first load, nor when the editor has gone
  // elsewhere meanwhile.
  useLayoutEffect(() => {
    const control = askedWith.current;
    if (control === null || loading) return;
    askedWith.current = null;
    if (control.isConnected && !control.matches(":disabled")) return;
    if (!focusIsFree(control)) return;
    const target =
      tryAgainButton.current ?? listElement.current ?? refreshButton.current ?? status.current;
    target?.focus();
  }, [loading]);

  // Once the import's outcome is on screen, focus goes to the sentence that says what it made.
  useLayoutEffect(() => {
    const started = importedWith.current;
    if (started === null || outcome === null) return;
    importedWith.current = null;
    if (started.control === null || focusIsFree(started.control)) outcomeSentence.current?.focus();
  }, [outcome]);

  const createDrafts = async () => {
    if (importing || chosen.length === 0) return;
    importedWith.current = { control: focusedControl() };
    setImporting(true);
    setOutcome(null);
    try {
      const result = await importTicketSales(chosen, client);
      setDone((before) => {
        const after = new Set(before);
        for (const { sale } of result.imported) after.add(sale.id);
        for (const sale of result.skipped) after.add(sale.id);
        return after;
      });
      setPicked(new Set());
      setOutcome({ result });
    } catch (error) {
      // Sanity runs the creations as one transaction: when it fails, it made nothing.
      console.error("Creating the draft events from Zeffy failed:", error);
      setOutcome({ failed: true });
    } finally {
      setImporting(false);
    }
  };

  const toggle = (id: string, on: boolean) =>
    setPicked((before) => {
      const after = new Set(before);
      if (on) after.add(id);
      else after.delete(id);
      return after;
    });

  const drafts =
    outcome && "result" in outcome ? outcome.result.imported.flatMap((each) => each.drafts) : [];
  const skipped = outcome && "result" in outcome ? outcome.result.skipped : [];

  return (
    <Card height="fill" overflow="auto" padding={[3, 4, 5]} ref={root}>
      <Container width={1}>
        <Stack gap={5}>
          <Stack gap={4}>
            <Heading as="h1" size={3}>
              Import from Zeffy
            </Heading>
            <Text size={1}>
              Make draft events from the Society&rsquo;s ticket sales on Zeffy that no event links
              to yet. Each draft gets the ticket sale&rsquo;s title, description, dates and link.
              Then open each draft, add the venue and the category, and publish it: nothing is
              published until you do.
            </Text>
          </Stack>

          {outcome && (
            <Card
              border
              radius={2}
              padding={3}
              tone={"failed" in outcome ? "critical" : "positive"}
            >
              <Stack gap={3}>
                <Box style={FOCUS_ROOM} ref={outcomeSentence} tabIndex={-1}>
                  <Text size={1} weight="semibold">
                    {"failed" in outcome
                      ? "The draft events couldn't be created, so nothing changed. Try again in a minute. If it keeps happening, ask an administrator whether your Studio account may create events."
                      : drafts.length === 0
                        ? "Nothing was created: events link to those ticket sales by now."
                        : `Created ${drafts.length} draft ${drafts.length === 1 ? "event" : "events"}. Open each one to add the venue and the category, then publish it.`}
                  </Text>
                </Box>
                {drafts.length > 0 && (
                  <Stack as="ul" gap={3} aria-label="The draft events created">
                    {drafts.map((draft) => (
                      <Box as="li" key={draft._id}>
                        <Text size={1}>
                          <DraftLink id={draft._id.replace(/^drafts\./, "")}>
                            {draftName(draft)}
                          </DraftLink>
                        </Text>
                      </Box>
                    ))}
                  </Stack>
                )}
                {drafts.length > 0 && skipped.length > 0 && (
                  <Text size={1}>
                    Nothing was made for {skipped.map((sale) => sale.title).join(", ")}: events link
                    to {skipped.length === 1 ? "it" : "them"} by now.
                  </Text>
                )}
              </Stack>
            </Card>
          )}

          {/* The answer: a problem's card, or the list. It stays the same element throughout. */}
          <Card tone={problem ? "caution" : "inherit"} padding={problem ? 3 : 0} radius={2}>
            <Stack gap={4}>
              {/* The status region: there from the first render, and only its text changes. */}
              <Flex gap={2} align="center">
                {(loading || importing) && sales.length === 0 && <Spinner muted aria-hidden />}
                <Box flex={1} style={FOCUS_ROOM} role="status" ref={status} tabIndex={-1}>
                  <Text size={1} muted={loading || importing}>
                    {statusText}
                  </Text>
                </Box>
              </Flex>

              {problem && problem !== "not-connected" && (
                <Flex gap={2} wrap="wrap">
                  {problem === "sign-in" && (
                    <Button
                      as="a"
                      href="/sign-in"
                      target="_blank"
                      rel="noopener noreferrer"
                      mode="ghost"
                      text="Sign in to the website (opens a new tab)"
                    />
                  )}
                  <Button mode="ghost" text="Try again" ref={tryAgainButton} onClick={askAgain} />
                </Flex>
              )}

              {sales.length > 0 && (
                <Stack
                  as="ul"
                  gap={2}
                  aria-label="Ticket sales on Zeffy that no event links to"
                  aria-busy={loading}
                  ref={listElement}
                  tabIndex={-1}
                >
                  {sales.map((sale) => (
                    <SaleRow
                      key={sale.id}
                      sale={sale}
                      picked={picked.has(sale.id)}
                      disabled={importing}
                      onToggle={(on) => toggle(sale.id, on)}
                    />
                  ))}
                </Stack>
              )}

              {!problem && value && (
                <Flex gap={2} align="center" wrap="wrap">
                  {sales.length > 0 && (
                    <Button
                      tone="primary"
                      text={
                        chosen.length > 1
                          ? `Create draft events for ${chosen.length} ticket sales`
                          : "Create draft events"
                      }
                      disabled={importing || chosen.length === 0}
                      onClick={createDrafts}
                    />
                  )}
                  <Button
                    mode="bleed"
                    text="Refresh"
                    ref={refreshButton}
                    disabled={importing}
                    onClick={askAgain}
                  />
                  {(loading || importing) && sales.length > 0 && <Spinner muted aria-hidden />}
                  {sales.length > 0 && chosen.length === 0 && !importing && (
                    <Text size={1} muted>
                      Tick the ticket sales to import first.
                    </Text>
                  )}
                </Flex>
              )}
            </Stack>
          </Card>
        </Stack>
      </Container>
    </Card>
  );
}

function SaleRow({
  sale,
  picked,
  disabled,
  onToggle,
}: {
  sale: ImportableTicketSale;
  picked: boolean;
  disabled: boolean;
  onToggle: (on: boolean) => void;
}) {
  const id = `zeffy-import-${sale.id}`;
  return (
    <Card as="li" border radius={2} padding={3} tone={picked ? "primary" : "default"}>
      <Flex gap={3} align="flex-start">
        <Box paddingTop={1}>
          <Checkbox
            id={id}
            checked={picked}
            disabled={disabled}
            aria-describedby={`${id}-details`}
            onChange={(event) => onToggle(event.currentTarget.checked)}
          />
        </Box>
        <Stack flex={1} gap={2}>
          <Text as="label" htmlFor={id} weight="semibold" style={{ cursor: "pointer" }}>
            {sale.title}
          </Text>
          <Stack gap={2} id={`${id}-details`}>
            <Text size={1} muted>
              {ticketSaleDatesText(sale.dates)}
            </Text>
            <Text size={1} muted>
              {importSummary(sale.dates)}
            </Text>
          </Stack>
        </Stack>
      </Flex>
    </Card>
  );
}

/** The tool as the Studio shows it, with the editor's Sanity client. */
export function ZeffyImportTool() {
  const sanity = useClient({ apiVersion });
  const client = useMemo<ImportClient>(
    () => ({
      query: (query, params) => sanity.fetch(query, params, { perspective: "raw" }),
      async createMissing(documents) {
        const transaction = documents.reduce(
          (each, document) => each.createIfNotExists(document),
          sanity.transaction(),
        );
        const { results } = await transaction.commit();
        // A document that was there already comes back as "update", its content unchanged.
        return results.filter((result) => result.operation === "create").map((result) => result.id);
      },
    }),
    [sanity],
  );
  return <TicketSaleImport client={client} />;
}

/** The Studio's Import from Zeffy tool (sanity.config.ts). */
export const zeffyImportTool: Tool = {
  name: "zeffy-import",
  title: "Import from Zeffy",
  component: ZeffyImportTool,
};
