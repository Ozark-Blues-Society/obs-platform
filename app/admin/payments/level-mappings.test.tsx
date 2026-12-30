import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  REVIEW_MESSAGES,
  type AddMappingState,
  type LevelMapping,
  type ReviewState,
} from "@/lib/zeffy/review-state";
import { LevelMappings } from "./level-mappings";

const MAPPINGS: LevelMapping[] = [
  { campaignId: "campaign-1", rateId: "rate-1", level: "individual" },
  { campaignId: "campaign-1", rateId: "rate-2", level: "artist" },
];

const rowOf = (rateId: string) =>
  within(screen.getByRole("list", { name: "Mapped rates" }))
    .getByText(`Rate ${rateId}`)
    .closest("li") as HTMLElement;

const addForm = () =>
  screen.getByRole("heading", { name: "Add a rate" }).closest("form") as HTMLFormElement;

describe("LevelMappings", () => {
  it("lists each mapped rate with its level, to change or remove", () => {
    render(<LevelMappings mappings={MAPPINGS} add={vi.fn()} update={vi.fn()} />);

    const band = rowOf("rate-2");
    expect(band).toHaveTextContent("Rate rate-2 of campaign campaign-1");
    const level = within(band).getByLabelText("Level");
    expect(level).toHaveValue("artist");
    expect(level).toHaveAccessibleDescription("Rate rate-2 of campaign campaign-1");
    expect(within(band).getByRole("button", { name: "Remove" })).toHaveAccessibleDescription(
      "Rate rate-2 of campaign campaign-1",
    );
  });

  it("sends a changed level and announces it", async () => {
    const update = vi.fn(async (): Promise<ReviewState> => ({
      status: "done",
      message: "Rate rate-2 now buys Sponsor memberships.",
    }));
    render(<LevelMappings mappings={MAPPINGS} add={vi.fn()} update={update} />);

    const band = rowOf("rate-2");
    fireEvent.change(within(band).getByLabelText("Level"), { target: { value: "sponsor" } });
    fireEvent.click(within(band).getByRole("button", { name: "Save level" }));

    expect(await screen.findByText("Rate rate-2 now buys Sponsor memberships.")).toBeVisible();
    const [, sent] = update.mock.calls[0] as unknown as [ReviewState, FormData];
    expect(Object.fromEntries(sent)).toEqual({
      campaignId: "campaign-1",
      rateId: "rate-2",
      level: "sponsor",
      intent: "change",
    });
  });

  it("sends a removal and explains a refusal", async () => {
    const update = vi.fn(async (): Promise<ReviewState> => ({
      status: "error",
      message: REVIEW_MESSAGES.mappingGone,
    }));
    render(<LevelMappings mappings={MAPPINGS} add={vi.fn()} update={update} />);

    fireEvent.click(within(rowOf("rate-1")).getByRole("button", { name: "Remove" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(REVIEW_MESSAGES.mappingGone);
    const [, sent] = update.mock.calls[0] as unknown as [ReviewState, FormData];
    expect(sent.get("intent")).toBe("remove");
    expect(sent.get("rateId")).toBe("rate-1");
  });

  it("says when no rate is mapped", () => {
    render(<LevelMappings mappings={[]} add={vi.fn()} update={vi.fn()} />);
    expect(screen.getByText(/^No rates are mapped yet/)).toBeVisible();
    expect(screen.queryByRole("list", { name: "Mapped rates" })).toBeNull();
  });

  it("adds a rate, and shows a field's problem with what was typed kept", async () => {
    let answer: AddMappingState = {
      status: "error",
      field: "rateId",
      message: REVIEW_MESSAGES.rateMissing,
      values: { campaignId: "campaign-9", rateId: "", level: "individual" },
    };
    const add = vi.fn(async (): Promise<AddMappingState> => answer);
    render(<LevelMappings mappings={MAPPINGS} add={add} update={vi.fn()} />);
    const form = addForm();

    fireEvent.change(within(form).getByLabelText("Campaign id"), {
      target: { value: "campaign-9" },
    });
    fireEvent.change(within(form).getByLabelText("Level"), { target: { value: "individual" } });
    fireEvent.click(within(form).getByRole("button", { name: "Add rate" }));

    const rate = within(form).getByLabelText("Rate id");
    expect(await within(form).findByRole("alert")).toHaveTextContent(REVIEW_MESSAGES.rateMissing);
    expect(rate).toHaveAttribute("aria-invalid", "true");
    expect(within(form).getByLabelText("Campaign id")).toHaveValue("campaign-9");
    expect(within(form).getByLabelText("Level")).toHaveValue("individual");

    answer = { status: "added", message: "Added rate rate-9 as Individual." };
    fireEvent.change(rate, { target: { value: "rate-9" } });
    fireEvent.click(within(form).getByRole("button", { name: "Add rate" }));

    // The status region is always in the page, empty until the rate is added: wait for its text.
    await waitFor(() =>
      expect(within(form).getByRole("status")).toHaveTextContent(
        "Added rate rate-9 as Individual.",
      ),
    );
    const [, sent] = add.mock.calls[1] as unknown as [AddMappingState, FormData];
    expect(Object.fromEntries(sent)).toEqual({
      campaignId: "campaign-9",
      rateId: "rate-9",
      level: "individual",
    });
  });
});
