// The events calendar's address (backlog P-2): ?month=2026-12 picks the month (this month by
// default), ?view=list shows it as a list, ?category=jam filters it and ?q=riverbend searches it
// (decision 0041). Plain functions, because the page (a server component) and the calendar (a
// client component) both use them: a client component's own exports can't be called from the server.
import { isMonth, societyMonth } from "@/lib/society-time";
import { EVENTS_PATH } from "@/sanity/paths";
import { EVENT_CATEGORIES, type OptionValue } from "@/sanity/schemas/options";
import { searchWords } from "./search";

export type CalendarView = "month" | "list";
export type CategoryFilter = "all" | OptionValue<typeof EVENT_CATEGORIES>;

/** The category filters, "All" first, with the labels the pills show. */
export const CATEGORY_FILTERS: readonly { value: CategoryFilter; label: string }[] = [
  { value: "all", label: "All" },
  ...EVENT_CATEGORIES.map(({ value, title }) => ({ value, label: title })),
];

export function isCategoryFilter(value: unknown): value is CategoryFilter {
  return CATEGORY_FILTERS.some((option) => option.value === value);
}

/** The longest search the box and the address take, in characters. */
export const QUERY_MAX = 100;

/**
 * A search as the address keeps it: with single spaces and none around it, QUERY_MAX characters at
 * most. "" is no search, and so is text with no word to look for, such as "?".
 */
export function readQuery(value: string | undefined): string {
  const query = (value ?? "").trim().replace(/\s+/g, " ").slice(0, QUERY_MAX).trim();
  return searchWords(query).length > 0 ? query : "";
}

type SearchParams = Record<string, string | string[] | undefined>;

/** What the address asks for; anything it doesn't say, or says wrong, is the default. */
export function readCalendarParams(params: SearchParams, now: Date) {
  const first = (key: string) => {
    const value = params[key];
    return Array.isArray(value) ? value[0] : value;
  };
  const month = first("month");
  return {
    month: isMonth(month) ? month : societyMonth(now),
    ...choices(first("view"), first("category"), first("q")),
  };
}

/**
 * The view, category and search in the browser's address (useSearchParams), read as
 * readCalendarParams reads them: the first value of each, the default if it's missing or wrong.
 */
export function readCalendarChoices(search: { get(key: string): string | null }) {
  const first = (key: string) => search.get(key) ?? undefined;
  return choices(first("view"), first("category"), first("q"));
}

function choices(
  view: string | undefined,
  category: string | undefined,
  query: string | undefined,
) {
  return {
    view: (view === "list" ? "list" : "month") as CalendarView,
    category: isCategoryFilter(category) ? category : ("all" as CategoryFilter),
    query: readQuery(query),
  };
}

/** The calendar's address for a month, view, category and search, leaving out the defaults. */
export function calendarHref(
  month: string,
  view: CalendarView,
  category: CategoryFilter,
  query = "",
): string {
  const params = new URLSearchParams({ month });
  if (view !== "month") params.set("view", view);
  if (category !== "all") params.set("category", category);
  if (query) params.set("q", query);
  return `${EVENTS_PATH}?${params}`;
}
