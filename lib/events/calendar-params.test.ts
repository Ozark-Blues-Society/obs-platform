import { describe, expect, it } from "vitest";
import {
  calendarHref,
  isCategoryFilter,
  QUERY_MAX,
  readCalendarChoices,
  readCalendarParams,
  readQuery,
} from "./calendar-params";

// 9 AM on November 27, 2026 in Central Time.
const NOW = new Date("2026-11-27T15:00:00Z");

describe("readCalendarParams", () => {
  it("reads the month, view, category and search from the address", () => {
    const params = { month: "2027-03", view: "list", category: "jam", q: " eureka  springs " };
    expect(readCalendarParams(params, NOW)).toEqual({
      month: "2027-03",
      view: "list",
      category: "jam",
      query: "eureka springs",
    });
    expect(readCalendarParams({ month: ["2027-04", "2027-05"] }, NOW).month).toBe("2027-04");
  });

  it("falls back to this month, the grid, every category and no search", () => {
    const defaults = { month: "2026-11", view: "month", category: "all", query: "" };
    expect(readCalendarParams({}, NOW)).toEqual(defaults);
    expect(readCalendarParams({ month: "2026-13", view: "agenda", category: "Jam" }, NOW)).toEqual(
      defaults,
    );
    // Years only a mistyped address has (lib/society-time.ts, isMonth).
    for (const month of ["0050-01", "9999-12"]) {
      expect(readCalendarParams({ month }, NOW).month, month).toBe("2026-11");
    }
    // 11 PM on November 30 in Central Time is already December in UTC.
    expect(readCalendarParams({}, new Date("2026-12-01T05:00:00Z")).month).toBe("2026-11");
  });
});

describe("readCalendarChoices", () => {
  it("reads the choices from the browser's address as readCalendarParams does", () => {
    const search = new URLSearchParams("month=2027-03&view=list&category=jam&category=society&q=b");
    expect(readCalendarChoices(search)).toEqual({ view: "list", category: "jam", query: "b" });
    expect(readCalendarChoices(new URLSearchParams("view=agenda&category=Jam&q=%3F"))).toEqual({
      view: "month",
      category: "all",
      query: "",
    });
  });
});

describe("readQuery", () => {
  it("keeps a search up to its longest, and nothing without a word to look for", () => {
    expect(readQuery("Morano's  ")).toBe("Morano's");
    expect(readQuery("a".repeat(QUERY_MAX + 1))).toHaveLength(QUERY_MAX);
    for (const none of [undefined, "", "  ", "?!"]) expect(readQuery(none)).toBe("");
  });
});

describe("calendarHref and isCategoryFilter", () => {
  it("leaves the defaults out of the address", () => {
    expect(calendarHref("2026-12", "month", "all")).toBe("/events?month=2026-12");
    expect(calendarHref("2026-12", "list", "society")).toBe(
      "/events?month=2026-12&view=list&category=society",
    );
    // The month stays first: app/robots.ts keeps search engines out of "/events?month=".
    expect(calendarHref("2026-12", "month", "all", "r&b")).toBe("/events?month=2026-12&q=r%26b");
  });

  it("knows the categories", () => {
    expect(["all", "concert", "jam", "workshop", "society"].every(isCategoryFilter)).toBe(true);
    expect(isCategoryFilter("Jam")).toBe(false);
    expect(isCategoryFilter(undefined)).toBe(false);
  });
});
