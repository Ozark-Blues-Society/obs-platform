import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { MemberPayment, WaitingPayment } from "@/lib/admin/member-payments";
import { societyInstant } from "@/lib/society-time";
import { WaitingPayments } from "../waiting-payments";
import { MemberSummary, PaymentTable } from "./member-details";

const at = (year: number, month: number, day: number) =>
  societyInstant({ year, month, day, hour: 12, minute: 0 }).toISOString();

describe("MemberSummary", () => {
  it("shows the member's contact details and membership", () => {
    render(
      <MemberSummary
        member={{
          id: "1",
          firstName: "Jesse",
          lastName: "Carter",
          email: "jesse.carter@example.com",
          phone: "+14795550106",
          level: "individual",
          expiresAt: at(2026, 12, 18),
          autoRenew: true,
          joinedAt: at(2021, 4, 2),
          status: "expiring",
        }}
      />,
    );
    const terms = screen.getAllByRole("term").map((term) => term.textContent);
    const details = screen.getAllByRole("definition").map((detail) => detail.textContent);
    expect(Object.fromEntries(terms.map((term, index) => [term, details[index]]))).toEqual({
      Email: "jesse.carter@example.com",
      Phone: "+14795550106",
      Level: "Individual",
      Status: "Expiring soon",
      "Membership until": "Dec 18, 2026 (renews by itself)",
      Joined: "2021",
    });
  });

  it("marks what someone who never paid doesn't have", () => {
    render(
      <MemberSummary
        member={{
          id: "3",
          firstName: null,
          lastName: null,
          email: "new.account@example.com",
          phone: null,
          level: null,
          expiresAt: null,
          autoRenew: false,
          joinedAt: null,
          status: "none",
        }}
      />,
    );
    expect(screen.getByText("Never paid")).toBeVisible();
    expect(screen.getAllByText("none")).toHaveLength(4);
  });
});

const payment = (changes: Partial<MemberPayment>): MemberPayment => ({
  id: "p1",
  kind: "check",
  amountCents: 5000,
  currency: "usd",
  paidAt: at(2026, 11, 27),
  level: "artist",
  periodEnd: at(2027, 11, 27),
  inZeffy: true,
  zeffyError: null,
  flagged: false,
  recordedBy: "Riley Staff",
  ...changes,
});

describe("PaymentTable", () => {
  it("lists each payment, newest first, with whether Zeffy has it and why not", () => {
    render(
      <PaymentTable
        payments={[
          payment({ id: "1", inZeffy: false, zeffyError: "not_verified" }),
          payment({ id: "2", kind: "cash", zeffyError: "conflict" }),
          payment({
            id: "3",
            kind: "zeffy",
            recordedBy: null,
            amountCents: 3000,
            level: "individual",
          }),
          payment({
            id: "4",
            kind: "zeffy",
            recordedBy: null,
            level: null,
            periodEnd: null,
            flagged: true,
          }),
          payment({ id: "5", kind: "import", recordedBy: null }),
        ]}
      />,
    );
    const table = screen.getByRole("table", { name: "Payments, newest first" });
    const [header, notInZeffy, conflict, zeffy, flagged, imported] =
      within(table).getAllByRole("row");
    expect(
      within(header)
        .getAllByRole("columnheader")
        .map((cell) => cell.textContent),
    ).toEqual(["Paid", "How", "Amount", "Level", "Membership until", "Zeffy", "Recorded by"]);
    expect(within(notInZeffy).getByRole("rowheader")).toHaveTextContent("Nov 27, 2026");
    expect(notInZeffy).toHaveTextContent(
      "Check$50.00ArtistNov 27, 2027Not in Zeffy yet" +
        "Zeffy takes payments from the website only once the Society finishes Zeffy's verification." +
        "Riley Staff",
    );
    expect(conflict).toHaveTextContent("Cash$50.00ArtistNov 27, 2027Two records");
    expect(conflict).toHaveTextContent("two records of it");
    expect(zeffy).toHaveTextContent("Zeffy$30.00IndividualNov 27, 2027In Zeffy");
    expect(within(flagged).getByRole("link", { name: "Payment review" })).toHaveAttribute(
      "href",
      "/admin/payments",
    );
    expect(flagged).toHaveTextContent("Waiting for review");
    expect(imported).toHaveTextContent("Imported");
    expect(imported).not.toHaveTextContent("Zeffy");
  });

  it("says when there are none", () => {
    render(<PaymentTable payments={[]} />);
    expect(screen.getByText("No payments yet.")).toBeVisible();
  });
});

describe("WaitingPayments", () => {
  const waiting = (changes: Partial<WaitingPayment>): WaitingPayment => ({
    id: "w1",
    profileId: "00000000-0000-4000-8100-000000000006",
    memberName: "Jesse Carter",
    kind: "check",
    paidAt: at(2026, 11, 27),
    level: "individual",
    inZeffy: false,
    zeffyError: null,
    ...changes,
  });
  const conflict = (changes: Partial<WaitingPayment>) =>
    waiting({ inZeffy: true, zeffyError: "conflict", ...changes });

  it("shows nothing when every check and cash payment is in Zeffy", () => {
    const { container } = render(<WaitingPayments payments={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("lists the ones that aren't, each linked to its member, with the reason", () => {
    render(
      <WaitingPayments
        payments={[
          waiting({ id: "w1", zeffyError: "not_connected" }),
          waiting({ id: "w2", kind: "cash", profileId: null, memberName: null, level: null }),
        ]}
      />,
    );
    expect(screen.getByRole("heading", { name: "Not in Zeffy yet (2)" })).toBeVisible();
    const table = screen.getByRole("table", {
      name: "Check and cash payments not in Zeffy yet, oldest first",
    });
    const [header, jesse, deleted] = within(table).getAllByRole("row");
    expect(
      within(header)
        .getAllByRole("columnheader")
        .map((cell) => cell.textContent),
    ).toEqual(["Member", "How", "Paid", "Level", "Why"]);
    expect(within(jesse).getByRole("link", { name: "Jesse Carter" })).toHaveAttribute(
      "href",
      "/admin/members/00000000-0000-4000-8100-000000000006",
    );
    expect(jesse).toHaveTextContent(
      "CheckNov 27, 2026IndividualThe website isn't connected to Zeffy yet.",
    );
    expect(within(deleted).getByRole("rowheader")).toHaveTextContent("A deleted account");
    expect(deleted).toHaveTextContent("It's waiting to be written to Zeffy.");
    expect(screen.queryByRole("heading", { name: /^Two records/ })).toBeNull();
  });

  it("counts only the payments Zeffy lacks, and lists those with two records under their own heading", () => {
    render(
      <WaitingPayments
        payments={[
          waiting({ id: "w1", zeffyError: "not_connected" }),
          conflict({ id: "c1", memberName: "Ada Lovell", kind: "cash", level: "artist" }),
          waiting({ id: "w2", zeffyError: "busy" }),
        ]}
      />,
    );
    expect(screen.getByRole("heading", { name: "Not in Zeffy yet (2)" })).toBeVisible();
    const notInZeffy = screen.getByRole("table", {
      name: "Check and cash payments not in Zeffy yet, oldest first",
    });
    expect(within(notInZeffy).getAllByRole("row")).toHaveLength(3);
    expect(notInZeffy).not.toHaveTextContent("Ada Lovell");

    const section = screen.getByRole("region", { name: "Two records (1)" });
    expect(section).toHaveTextContent(
      "Zeffy has these check and cash payments, but the website has two records of each. " +
        "Please tell the website’s technical contact.",
    );
    const twoRecords = within(section).getByRole("table", {
      name: "Check and cash payments with two records, oldest first",
    });
    const [header, ada] = within(twoRecords).getAllByRole("row");
    expect(
      within(header)
        .getAllByRole("columnheader")
        .map((cell) => cell.textContent),
    ).toEqual(["Member", "How", "Paid", "Level"]);
    expect(within(ada).getByRole("link", { name: "Ada Lovell" })).toHaveAttribute(
      "href",
      "/admin/members/00000000-0000-4000-8100-000000000006",
    );
    expect(ada).toHaveTextContent("CashNov 27, 2026Artist");
  });

  it("shows only the two-records list when Zeffy has every payment", () => {
    render(<WaitingPayments payments={[conflict({ id: "c1" })]} />);
    expect(screen.getByRole("heading", { name: "Two records (1)" })).toBeVisible();
    expect(screen.queryByRole("heading", { name: /^Not in Zeffy yet/ })).toBeNull();
    expect(screen.getAllByRole("table")).toHaveLength(1);
  });
});
