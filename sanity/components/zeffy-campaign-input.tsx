// The event's Zeffy ticket sale field in the Content Studio (backlog Z-1): a list of the Society's
// ticket sales on Zeffy to pick from, above the field's own two values (the web address and the
// campaign code). Picking one fills in both. When the list can't be had (no website sign-in, Zeffy
// not connected or not answering), it says why, and the editor can still paste the web address.
//
// The list comes from the website (app/api/zeffy/campaigns/route.ts), which asks Zeffy with the
// site's API key and lets only editors and administrators have it, by their website sign-in: the
// Studio is on the same site, so the browser sends that sign-in along.
//
// With the keyboard (op-tpw2.3): the last answer stays on screen while the next one loads, so the
// control the editor used keeps focus. When that control is gone, or can't be used again (Next on
// the last page), focus moves to what took its place. One status region, there from the first
// render, reads out the loading, page and problem texts.
import { Box, Button, Card, Flex, Spinner, Stack, Text } from "@sanity/ui";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { set, setIfMissing, unset, type ObjectInputProps } from "sanity";
import {
  TICKET_SALES_PATH,
  ticketSaleDatesText,
  type TicketSale,
  type TicketSalesError,
  type TicketSalesPage,
  type TicketSalesProblem,
} from "@/lib/zeffy/ticket-sale-link";

/** The field's value (sanity/schemas/objects/zeffy-campaign.ts). */
export type ZeffyCampaignValue = { _type?: string; campaignId?: string; url?: string };

/** Why there's no list, as the picker tells it: the route's reasons, or no proper answer at all. */
export type PickerProblem = TicketSalesProblem | "unavailable";

/** One page of the list, or why there's none. */
export type LoadResult =
  { page: TicketSalesPage } | { problem: PickerProblem; retryAfterSeconds?: number };

const PROBLEMS: readonly TicketSalesProblem[] = [
  "sign-in",
  "not-editor",
  "bad-request",
  "not-connected",
  "unreachable",
  "busy",
];

function isTicketSalesPage(body: unknown): body is TicketSalesPage {
  const page = body as Partial<TicketSalesPage> | null;
  return (
    typeof page === "object" &&
    page !== null &&
    Array.isArray(page.sales) &&
    typeof page.page === "number" &&
    typeof page.pageCount === "number"
  );
}

function isTicketSalesError(body: unknown): body is TicketSalesError {
  const problem = (body as Partial<TicketSalesError> | null)?.problem;
  return typeof problem === "string" && (PROBLEMS as readonly string[]).includes(problem);
}

/** Asks the website for a page of the list. Rejects only when `signal` aborts it. */
export async function loadTicketSales(page: number, signal: AbortSignal): Promise<LoadResult> {
  try {
    const response = await fetch(`${TICKET_SALES_PATH}?page=${page}`, {
      headers: { accept: "application/json" },
      credentials: "same-origin",
      cache: "no-store",
      signal,
    });
    const body: unknown = await response.json().catch(() => null);
    if (response.ok && isTicketSalesPage(body)) return { page: body };
    if (isTicketSalesError(body)) {
      return { problem: body.problem, retryAfterSeconds: body.retryAfterSeconds };
    }
  } catch (error) {
    if (signal.aborted) throw error;
  }
  return { problem: "unavailable" };
}

const PASTE = "paste the ticket sale's web address below";

/** What the picker says when there's no list. Each ends by pointing at the web address field. */
export const PROBLEM_MESSAGES: Record<PickerProblem, string> = {
  "sign-in": `To pick from the Society's ticket sales on Zeffy, sign in to the website with your editor account, in this browser, then select Try again. Or ${PASTE}.`,
  "not-editor": `The list of ticket sales is for website accounts with the Editor role, and yours doesn't have it. An administrator can give it to you. Meanwhile, ${PASTE}.`,
  "not-connected": `Zeffy isn't connected to the website yet, so there's no list of ticket sales. Copy the address of the ticket sale's page on Zeffy, and ${PASTE}.`,
  unreachable: `Zeffy isn't connected right now: the website couldn't get the list of ticket sales from it. Try again in a few minutes, or ${PASTE}.`,
  busy: `Zeffy is busy right now. Try again in a minute, or ${PASTE}.`,
  "bad-request": `The list of ticket sales isn't available right now. Try again in a minute, or ${PASTE}.`,
  unavailable: `The list of ticket sales isn't available right now. Try again in a minute, or ${PASTE}.`,
};

const LOADING_TEXT = "Getting the ticket sales from Zeffy…";

const NO_SALES_TEXT =
  "There are no ticket sales on Zeffy to pick from. Set up the ticket sale on Zeffy first, then select Refresh.";

/** What the status region says about a page of the list: how many there are, and which page. */
function pageStatusText({ page, pageCount, total }: TicketSalesPage): string {
  const count = `${total} ${total === 1 ? "ticket sale" : "ticket sales"} on Zeffy.`;
  return pageCount > 1 ? `${count} Page ${page} of ${pageCount}.` : count;
}

/** Out of sight but read by screen readers, as Tailwind's `sr-only` (not in the Studio) does it. */
const VISUALLY_HIDDEN: CSSProperties = {
  position: "absolute",
  width: 1,
  height: 1,
  padding: 0,
  margin: -1,
  overflow: "hidden",
  clipPath: "inset(50%)",
  whiteSpace: "nowrap",
  border: 0,
};

/**
 * Room around text that focus can go to. @sanity/ui trims Text's box to its capital letters, so a
 * focus outline drawn on it crosses the letters: the Box around the text takes focus instead,
 * padded clear of them, with negative margins so that nothing moves.
 */
const FOCUS_ROOM: CSSProperties = { padding: "4px 0", margin: "-4px 0" };

/** Whether focus is still on `control`, or fell to the page, so moving it takes it from nothing. */
function focusIsFree(control: Element): boolean {
  const active = document.activeElement;
  return active === null || active === document.body || active === control;
}

export function TicketSalePicker({
  linkedId,
  linkedUrl,
  readOnly,
  onPick,
  onRemove,
  load = loadTicketSales,
}: {
  /** The linked ticket sale's campaign code, if it was picked. */
  linkedId?: string;
  /** The linked ticket sale's web address, picked or pasted. */
  linkedUrl?: string;
  readOnly: boolean;
  onPick: (sale: TicketSale) => void;
  onRemove: () => void;
  /** Tests pass a stand-in for the website. */
  load?: (page: number, signal: AbortSignal) => Promise<LoadResult>;
}) {
  const [page, setPage] = useState(1);
  // Try again and Refresh ask for the same page once more.
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<{ key: string; result: LoadResult } | null>(null);
  // The ticket sale picked here, to name it even when the list shows another page.
  const [picked, setPicked] = useState<TicketSale | null>(null);

  const key = `${page}/${attempt}`;
  useEffect(() => {
    const controller = new AbortController();
    load(page, controller.signal).then(
      (result) => {
        if (!controller.signal.aborted) setLoaded({ key: `${page}/${attempt}`, result });
      },
      () => {
        // Aborted: a newer request replaced this one.
      },
    );
    return () => controller.abort();
  }, [load, page, attempt]);

  // The last answer stays on screen while the next one loads, and so do its buttons.
  const shown = loaded?.result ?? null;
  const loading = loaded?.key !== key;
  const problem = shown && "problem" in shown ? shown.problem : null;
  const list = shown && "page" in shown ? shown.page : null;
  const sales = list?.sales ?? [];
  const linkedSale = linkedId
    ? ([picked, ...sales].find((sale) => sale?.id === linkedId) ?? null)
    : null;
  const statusText = loading
    ? LOADING_TEXT
    : problem
      ? PROBLEM_MESSAGES[problem]
      : list && sales.length > 0
        ? pageStatusText(list)
        : NO_SALES_TEXT;

  const root = useRef<HTMLDivElement>(null);
  // The sentence that says what the field links to, or that it links to nothing.
  const sentence = useRef<HTMLDivElement>(null);
  const status = useRef<HTMLDivElement>(null);
  const listElement = useRef<HTMLUListElement>(null);
  const tryAgainButton = useRef<HTMLButtonElement>(null);
  const refreshButton = useRef<HTMLButtonElement>(null);
  // The control the editor asked for the next answer with, if it had focus.
  const askedWith = useRef<Element | null>(null);
  // What the editor did to the link (the ticket sale linked, or null for removed) and with what,
  // until the field's value shows it.
  const linkChange = useRef<{ to: string | null; control: Element | null } | null>(null);

  /** The focused element, when it's in the picker: the control the editor is using. */
  const focusedControl = () => {
    const active = document.activeElement;
    return active && root.current?.contains(active) ? active : null;
  };
  const ask = (change: () => void) => {
    askedWith.current = focusedControl();
    linkChange.current = null;
    change();
  };
  const tryAgain = () => ask(() => setAttempt((count) => count + 1));

  // Once the answer is in: if the control the editor used is gone (the problem's Try again, a list's
  // Refresh), or can't be used again (Chrome takes focus from a disabled button), focus goes to
  // what took its place. Never on the first load, nor when the editor has gone elsewhere meanwhile.
  useLayoutEffect(() => {
    const control = askedWith.current;
    if (control === null || loading) return;
    askedWith.current = null;
    if (control.isConnected && !control.matches(":disabled")) return;
    if (!focusIsFree(control)) return;
    // Only the answer's own elements are on screen, so the first one there is the right one.
    const target =
      tryAgainButton.current ?? listElement.current ?? refreshButton.current ?? status.current;
    target?.focus();
  }, [loading]);

  // Link turns its button into "Linked", and Remove takes its own row away: once the value shows
  // the change, focus goes to the sentence that says what the field now links to.
  useLayoutEffect(() => {
    const change = linkChange.current;
    if (change === null) return;
    if (change.to === null ? linkedId || linkedUrl : linkedId !== change.to) return;
    linkChange.current = null;
    if (change.control && focusIsFree(change.control)) sentence.current?.focus();
  }, [linkedId, linkedUrl]);

  return (
    <Card border radius={2} padding={3} ref={root}>
      <Stack gap={4}>
        {linkedId || linkedUrl ? (
          <Flex gap={3} align="center" wrap="wrap">
            <Box flex={1} style={{ minWidth: "12rem", ...FOCUS_ROOM }} ref={sentence} tabIndex={-1}>
              <Text size={1}>
                {linkedSale
                  ? `This event links to the ticket sale ${linkedSale.title} (${ticketSaleDatesText(linkedSale.dates)}).`
                  : "This event links to the ticket sale at the web address below."}
              </Text>
            </Box>
            <Button
              mode="ghost"
              tone="critical"
              text="Remove the ticket sale"
              disabled={readOnly}
              onClick={() => {
                linkChange.current = { to: null, control: focusedControl() };
                setPicked(null);
                onRemove();
              }}
            />
          </Flex>
        ) : (
          <Box style={FOCUS_ROOM} ref={sentence} tabIndex={-1}>
            <Text size={1}>
              Pick the event&rsquo;s ticket sale from the Society&rsquo;s ticket sales on Zeffy.
            </Text>
          </Box>
        )}

        {/* The answer: a problem's card, or the list. It stays the same element throughout. */}
        <Card tone={problem ? "caution" : "inherit"} padding={problem ? 3 : 0} radius={2}>
          <Stack gap={3}>
            {/* The status region: there from the first render, and only its text changes. Over a
                list it's out of sight, since the page buttons show the page. */}
            <Flex gap={2} align="center" style={sales.length > 0 ? VISUALLY_HIDDEN : undefined}>
              {loading && sales.length === 0 && <Spinner muted aria-hidden />}
              <Box flex={1} style={FOCUS_ROOM} role="status" ref={status} tabIndex={-1}>
                <Text size={1} muted={loading}>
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
                <Button mode="ghost" text="Try again" ref={tryAgainButton} onClick={tryAgain} />
              </Flex>
            )}

            {sales.length > 0 && (
              <Stack
                as="ul"
                gap={2}
                aria-label="The Society's ticket sales on Zeffy"
                aria-busy={loading}
                ref={listElement}
                tabIndex={-1}
              >
                {sales.map((sale) => {
                  const isLinked = sale.id === linkedId;
                  return (
                    <Card
                      as="li"
                      key={sale.id}
                      border
                      radius={2}
                      padding={3}
                      tone={isLinked ? "positive" : "default"}
                    >
                      <Flex gap={3} align="center" wrap="wrap">
                        <Box flex={1} style={{ minWidth: "12rem" }}>
                          <Stack gap={2}>
                            <Text weight="semibold">{sale.title}</Text>
                            <Text size={1} muted>
                              {ticketSaleDatesText(sale.dates)}
                            </Text>
                          </Stack>
                        </Box>
                        {isLinked ? (
                          <Text size={1} weight="semibold">
                            Linked
                          </Text>
                        ) : (
                          <Button
                            mode="ghost"
                            text="Link"
                            aria-label={`Link ${sale.title}`}
                            disabled={readOnly}
                            onClick={() => {
                              linkChange.current = { to: sale.id, control: focusedControl() };
                              setPicked(sale);
                              onPick(sale);
                            }}
                          />
                        )}
                      </Flex>
                    </Card>
                  );
                })}
              </Stack>
            )}

            {list && (
              <Flex gap={2} align="center" wrap="wrap">
                {list.pageCount > 1 && (
                  <Flex
                    as="nav"
                    aria-label="Pages of ticket sales"
                    gap={2}
                    align="center"
                    wrap="wrap"
                  >
                    <Button
                      mode="ghost"
                      text="Previous"
                      disabled={list.page <= 1}
                      onClick={() => ask(() => setPage(list.page - 1))}
                    />
                    <Text size={1}>
                      Page {list.page} of {list.pageCount}
                    </Text>
                    <Button
                      mode="ghost"
                      text="Next"
                      disabled={list.page >= list.pageCount}
                      onClick={() => ask(() => setPage(list.page + 1))}
                    />
                  </Flex>
                )}
                <Button mode="bleed" text="Refresh" ref={refreshButton} onClick={tryAgain} />
                {loading && sales.length > 0 && <Spinner muted aria-hidden />}
              </Flex>
            )}
          </Stack>
        </Card>
      </Stack>
    </Card>
  );
}

/** The field's input: the picker, then the field's own values. */
export function ZeffyCampaignInput(props: ObjectInputProps<ZeffyCampaignValue>) {
  const { value, onChange, readOnly, schemaType, renderDefault } = props;
  return (
    <Stack gap={4}>
      <TicketSalePicker
        linkedId={value?.campaignId}
        linkedUrl={value?.url}
        readOnly={Boolean(readOnly)}
        onPick={(sale) =>
          onChange([
            setIfMissing({ _type: schemaType.name }),
            set(sale.id, ["campaignId"]),
            set(sale.url, ["url"]),
          ])
        }
        onRemove={() => onChange(unset())}
      />
      {renderDefault(props)}
    </Stack>
  );
}
