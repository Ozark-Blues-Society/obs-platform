import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  NO_FILTERS,
  memberTotals,
  withStatus,
  type MemberFilters,
  type MemberRow,
} from "@/lib/admin/members-state";
import { societyInstant } from "@/lib/society-time";
import { MemberCount, MemberFiltersForm, MemberTable, MemberTotalsTable } from "./member-list";

const NOW = societyInstant({ year: 2026, month: 11, day: 30, hour: 10, minute: 0 });
const at = (year: number, month: number, day: number) =>
  societyInstant({ year, month, day, hour: 12, minute: 0 }).toISOString();

const member = (changes: Partial<MemberRow>): MemberRow => ({
  id: "1",
  firstName: "Marcus",
  lastName: "Lane",
  email: "marcus.lane@example.com",
  phone: null,
  level: "band",
  expiresAt: at(2027, 5, 5),
  autoRenew: false,
  joinedAt: at(2023, 5, 5),
  ...changes,
});

const MEMBERS = withStatus(
  [
    member({ id: "1" }),
    member({
      id: "2",
      firstName: "Jesse",
      lastName: "Carter",
      email: "jesse.carter@example.com",
      level: "individual",
      expiresAt: at(2026, 12, 18),
      autoRenew: true,
    }),
    member({
      id: "3",
      firstName: null,
      lastName: null,
      email: "new.account@example.com",
      level: null,
      expiresAt: null,
      joinedAt: null,
    }),
  ],
  NOW,
);

describe("MemberTotalsTable", () => {
  it("counts each level by status, then all levels, and says what it leaves out", () => {
    render(<MemberTotalsTable totals={memberTotals(MEMBERS)} />);
    const table = screen.getByRole("table", { name: "Members by level and status" });
    const rows = within(table)
      .getAllByRole("row")
      .map((row) => row.textContent);
    expect(rows).toEqual([
      "LevelActiveExpiring soonLapsedTotal",
      "Individual0101",
      "Band1001",
      "Business0000",
      "Sponsor0000",
      "All levels1102",
    ]);
    expect(screen.getByText(/Not counted: 1 account that never paid/)).toBeVisible();
  });
});

describe("MemberFiltersForm", () => {
  const filters: MemberFilters = { q: "lane", status: "expiring", level: "band" };

  it("is a search form that opens the list with its values in the address", () => {
    render(<MemberFiltersForm filters={filters} />);
    const form = screen.getByRole("search", { name: "Members" });
    expect(form).toHaveAttribute("method", "get");
    expect(form).toHaveAttribute("action", "/admin/members");
    expect(screen.getByRole("searchbox", { name: "Search" })).toHaveValue("lane");
    expect(screen.getByRole("searchbox", { name: "Search" })).toHaveAttribute("name", "q");
    expect(screen.getByRole("combobox", { name: "Status" })).toHaveValue("expiring");
    expect(screen.getByRole("combobox", { name: "Level" })).toHaveValue("band");
    expect(
      within(screen.getByRole("combobox", { name: "Status" }))
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(["All statuses", "Active", "Expiring soon", "Lapsed", "Never paid"]);
    expect(screen.getByRole("button", { name: "Show members" })).toHaveAttribute("type", "submit");
    expect(screen.getByRole("link", { name: "Show everyone" })).toHaveAttribute(
      "href",
      "/admin/members",
    );
  });

  it("offers no way back to everyone when everyone is listed", () => {
    render(<MemberFiltersForm filters={NO_FILTERS} />);
    expect(screen.getByRole("combobox", { name: "Status" })).toHaveValue("");
    expect(screen.queryByRole("link", { name: "Show everyone" })).toBeNull();
  });
});

describe("MemberCount", () => {
  it("says how many are listed, and exports them with the list's filters", () => {
    render(
      <MemberCount listed={2} total={340} filters={{ q: "", status: "lapsed", level: null }} />,
    );
    expect(screen.getByText("Showing 2 of 340 members.")).toBeVisible();
    const link = screen.getByRole("link", { name: "Export CSV of the 2 members listed" });
    expect(link).toHaveAttribute("href", "/admin/members/export?status=lapsed");
  });

  it("offers no export when nobody is listed", () => {
    render(<MemberCount listed={0} total={5} filters={{ ...NO_FILTERS, q: "zz" }} />);
    expect(screen.getByText("Showing 0 of 5 members.")).toBeVisible();
    expect(screen.queryByRole("link")).toBeNull();
  });
});

describe("MemberTable", () => {
  it("lists each member with their level, status, expiry and the year they joined", () => {
    render(<MemberTable members={MEMBERS} filters={NO_FILTERS} />);
    const table = screen.getByRole("table", { name: "Member list" });
    const [header, marcus, jesse, account] = within(table).getAllByRole("row");
    expect(
      within(header)
        .getAllByRole("columnheader")
        .map((cell) => cell.textContent),
    ).toEqual(["Name", "Email", "Level", "Status", "Expires", "Joined"]);
    expect(within(marcus).getByRole("rowheader")).toHaveTextContent("Marcus Lane");
    expect(marcus).toHaveTextContent("BandActiveMay 5, 20272023");
    expect(jesse).toHaveTextContent("IndividualExpiring soonDec 18, 2026Renews by itself");
    // An account that never paid: named by its email, with no membership.
    expect(within(account).getByRole("rowheader")).toHaveTextContent("new.account@example.com");
    expect(account).toHaveTextContent("Never paid");
    expect(within(account).getAllByText("none")).toHaveLength(3);
  });

  it("links each name to the member's page", () => {
    render(<MemberTable members={MEMBERS} filters={NO_FILTERS} />);
    expect(screen.getByRole("link", { name: "Marcus Lane" })).toHaveAttribute(
      "href",
      "/admin/members/1",
    );
    expect(screen.getByRole("link", { name: "new.account@example.com" })).toHaveAttribute(
      "href",
      "/admin/members/3",
    );
  });

  it("says why the list is empty", () => {
    const { rerender } = render(<MemberTable members={[]} filters={NO_FILTERS} />);
    expect(screen.getByText("Nobody has an account yet.")).toBeVisible();
    rerender(<MemberTable members={[]} filters={{ ...NO_FILTERS, level: "sponsor" }} />);
    expect(screen.getByText(/No members match/)).toBeVisible();
  });
});
