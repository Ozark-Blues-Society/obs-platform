// The event's Zeffy ticket sale field in the Content Studio (backlog Z-1): a list of the Society's
// ticket sales on Zeffy to pick from, above the field's own two values (the web address and the
// campaign code). Picking one fills in both. When the list can't be had (no website sign-in, Zeffy
// not connected or not answering), it says why, and the editor can still paste the web address.
//
// The list comes from the website (app/api/zeffy/campaigns/route.ts), which asks Zeffy with the
// site's API key and lets only editors and administrators have it, by their website sign-in: the
// Studio is on the same site, so the browser sends that sign-in along.
import { Box, Button, Card, Flex, Spinner, Stack, Text } from "@sanity/ui";
import { useEffect, useState } from "react";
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

  const result = loaded?.key === key ? loaded.result : null;
  const shown = result && "page" in result ? result.page : null;
  const linkedSale = linkedId
    ? ([picked, ...(shown?.sales ?? [])].find((sale) => sale?.id === linkedId) ?? null)
    : null;
  const tryAgain = () => setAttempt((count) => count + 1);

  return (
    <Card border radius={2} padding={3}>
      <Stack gap={4}>
        {linkedId || linkedUrl ? (
          <Flex gap={3} align="center" wrap="wrap">
            <Box flex={1} style={{ minWidth: "12rem" }}>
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
                setPicked(null);
                onRemove();
              }}
            />
          </Flex>
        ) : (
          <Text size={1}>
            Pick the event&rsquo;s ticket sale from the Society&rsquo;s ticket sales on Zeffy.
          </Text>
        )}

        {result === null ? (
          <Flex gap={2} align="center" role="status">
            <Spinner muted />
            <Text size={1} muted>
              Getting the ticket sales from Zeffy&hellip;
            </Text>
          </Flex>
        ) : "problem" in result ? (
          <Card tone="caution" padding={3} radius={2}>
            <Stack gap={3}>
              <Text size={1} role="status">
                {PROBLEM_MESSAGES[result.problem]}
              </Text>
              {result.problem !== "not-connected" && (
                <Flex gap={2} wrap="wrap">
                  {result.problem === "sign-in" && (
                    <Button
                      as="a"
                      href="/sign-in"
                      target="_blank"
                      rel="noopener noreferrer"
                      mode="ghost"
                      text="Sign in to the website (opens a new tab)"
                    />
                  )}
                  <Button mode="ghost" text="Try again" onClick={tryAgain} />
                </Flex>
              )}
            </Stack>
          </Card>
        ) : (
          <Stack gap={3}>
            {result.page.sales.length === 0 ? (
              <Text size={1} role="status">
                There are no ticket sales on Zeffy to pick from. Set up the ticket sale on Zeffy
                first, then select Refresh.
              </Text>
            ) : (
              <Stack as="ul" gap={2} aria-label="The Society's ticket sales on Zeffy">
                {result.page.sales.map((sale) => {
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
            <Flex gap={2} align="center" wrap="wrap">
              {result.page.pageCount > 1 && (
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
                    disabled={result.page.page <= 1}
                    onClick={() => setPage(result.page.page - 1)}
                  />
                  <Text size={1}>
                    Page {result.page.page} of {result.page.pageCount}
                  </Text>
                  <Button
                    mode="ghost"
                    text="Next"
                    disabled={result.page.page >= result.page.pageCount}
                    onClick={() => setPage(result.page.page + 1)}
                  />
                </Flex>
              )}
              <Button mode="bleed" text="Refresh" onClick={tryAgain} />
            </Flex>
          </Stack>
        )}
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
