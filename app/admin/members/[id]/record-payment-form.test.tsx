import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { RECORD_MESSAGES, type RecordPaymentState } from "@/lib/admin/member-payments-state";
import { RecordPaymentForm } from "./record-payment-form";

const PROFILE_ID = "00000000-0000-4000-8100-000000000031";
const REQUEST_ID = "00000000-0000-4000-8200-0000000000b1";
const NEXT_REQUEST_ID = "00000000-0000-4000-8200-0000000000b2";
const RANGE = { min: "2025-11-30", max: "2026-11-30" };

type Action = (state: RecordPaymentState, formData: FormData) => Promise<RecordPaymentState>;

function renderForm(action: Action) {
  return render(
    <RecordPaymentForm
      action={action}
      profileId={PROFILE_ID}
      requestId={REQUEST_ID}
      defaultLevel="band"
      paidOnRange={RANGE}
    />,
  );
}

function answering(...states: RecordPaymentState[]) {
  return vi.fn(async (): Promise<RecordPaymentState> => {
    const next = states.shift();
    if (!next) throw new Error("No answer left");
    return next;
  });
}

const sentForm = (action: ReturnType<typeof answering>, call = 0) =>
  Object.fromEntries((action.mock.calls[call] as unknown as [RecordPaymentState, FormData])[1]);

const recordButton = () => screen.getByRole("button", { name: "Record payment" });

describe("RecordPaymentForm", () => {
  it("asks how it was paid, the level and the day, with the member's level and today first", () => {
    renderForm(vi.fn());

    const paidBy = screen.getByRole("group", { name: "Paid by" });
    const radios = within(paidBy).getAllByRole("radio");
    expect(radios.map((radio) => radio.getAttribute("value"))).toEqual(["check", "cash"]);
    expect(within(paidBy).getByLabelText("Check")).not.toBeChecked();
    expect(within(paidBy).getByLabelText("Cash")).not.toBeChecked();

    const level = screen.getByLabelText("Level it pays for");
    expect(level).toHaveValue("band");
    expect(level).toHaveAccessibleDescription("It's recorded at the level's yearly dues.");
    expect(
      within(level)
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual([
      "Individual ($30 a year)",
      "Band ($50 a year)",
      "Business ($100 a year)",
      "Sponsor ($500 a year)",
    ]);

    const paidOn = screen.getByLabelText("Day it was paid");
    expect(paidOn).toHaveAttribute("type", "date");
    expect(paidOn).toHaveValue("2026-11-30");
    expect(paidOn).toHaveAttribute("min", "2025-11-30");
    expect(paidOn).toHaveAttribute("max", "2026-11-30");
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("sends the member, the form's request id and the answers", async () => {
    const action = answering({
      status: "recorded",
      zeffy: "waiting",
      message: "Recorded: a check.",
      requestId: NEXT_REQUEST_ID,
    });
    renderForm(action);

    fireEvent.click(screen.getByLabelText("Check"));
    fireEvent.change(screen.getByLabelText("Level it pays for"), { target: { value: "sponsor" } });
    fireEvent.change(screen.getByLabelText("Day it was paid"), {
      target: { value: "2026-11-27" },
    });
    fireEvent.click(recordButton());

    expect(await screen.findByText("Recorded: a check.")).toBeInTheDocument();
    expect(sentForm(action)).toEqual({
      profileId: PROFILE_ID,
      requestId: REQUEST_ID,
      kind: "check",
      level: "sponsor",
      paidOn: "2026-11-27",
    });
  });

  it("announces the payment, starts afresh, and sends the next one as a new payment", async () => {
    const action = answering(
      {
        status: "recorded",
        zeffy: "written",
        message: "Recorded: a cash payment.",
        requestId: NEXT_REQUEST_ID,
      },
      {
        status: "recorded",
        zeffy: "written",
        message: "Recorded: a check.",
        requestId: REQUEST_ID,
      },
    );
    renderForm(action);

    fireEvent.click(screen.getByLabelText("Cash"));
    // Read before the click: the message must land in the region that was already in the page.
    // Screen readers don't announce a region that mounts with its message already in it.
    const status = screen.getByRole("status");
    fireEvent.click(recordButton());

    expect(await screen.findByText("Recorded: a cash payment.")).toBeInTheDocument();
    expect(status).toHaveTextContent("Recorded: a cash payment.");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Cash")).not.toBeChecked();
    expect(screen.getByLabelText("Level it pays for")).toHaveValue("band");
    expect(screen.getByLabelText("Day it was paid")).toHaveValue("2026-11-30");

    fireEvent.click(screen.getByLabelText("Check"));
    fireEvent.click(recordButton());
    expect(await screen.findByText("Recorded: a check.")).toBeInTheDocument();
    expect(sentForm(action, 1)).toMatchObject({ requestId: NEXT_REQUEST_ID, kind: "check" });
  });

  it("shows a missing kind on the group, and keeps the other answers", async () => {
    renderForm(
      answering({
        status: "error",
        field: "kind",
        message: RECORD_MESSAGES.kindMissing,
        values: { kind: "", level: "sponsor", paidOn: "2026-11-27" },
        requestId: REQUEST_ID,
      }),
    );

    fireEvent.change(screen.getByLabelText("Level it pays for"), { target: { value: "sponsor" } });
    fireEvent.click(recordButton());

    expect(await screen.findByRole("alert")).toHaveTextContent(RECORD_MESSAGES.kindMissing);
    expect(screen.getByRole("group", { name: "Paid by" })).toHaveAccessibleDescription(
      RECORD_MESSAGES.kindMissing,
    );
    expect(screen.getByLabelText("Level it pays for")).toHaveValue("sponsor");
    expect(screen.getByLabelText("Day it was paid")).toHaveValue("2026-11-27");
  });

  it("shows a problem with the day on that field, with the kind still chosen", async () => {
    renderForm(
      answering({
        status: "error",
        field: "paidOn",
        message: RECORD_MESSAGES.paidOnFuture,
        values: { kind: "cash", level: "band", paidOn: "2026-12-01" },
        requestId: REQUEST_ID,
      }),
    );

    fireEvent.click(screen.getByLabelText("Cash"));
    fireEvent.click(recordButton());

    expect(await screen.findByRole("alert")).toHaveTextContent(RECORD_MESSAGES.paidOnFuture);
    const paidOn = screen.getByLabelText("Day it was paid");
    expect(paidOn).toHaveAttribute("aria-invalid", "true");
    expect(paidOn).toHaveAccessibleDescription(`Up to a year ago. ${RECORD_MESSAGES.paidOnFuture}`);
    expect(screen.getByLabelText("Cash")).toBeChecked();
    expect(screen.getByLabelText("Level it pays for")).not.toHaveAttribute("aria-invalid");
  });

  it("shows a problem that isn't about one field under the button", async () => {
    renderForm(
      answering({
        status: "error",
        field: null,
        message: RECORD_MESSAGES.unavailable,
        values: { kind: "check", level: "band", paidOn: "2026-11-30" },
        requestId: REQUEST_ID,
      }),
    );

    fireEvent.click(screen.getByLabelText("Check"));
    fireEvent.click(recordButton());

    expect(await screen.findByRole("alert")).toHaveTextContent(RECORD_MESSAGES.unavailable);
    expect(screen.getByLabelText("Day it was paid")).not.toHaveAttribute("aria-invalid");
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });
});
