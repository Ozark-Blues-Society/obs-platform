import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  VOLUNTEER_MESSAGES,
  type HelpOption,
  type VolunteerState,
  type VolunteerValues,
} from "@/lib/volunteer/signup-state";
import { VolunteerForm } from "./volunteer-form";

const HELP_WITH: HelpOption[] = [
  { label: "Door / merch table at shows", value: "Door / merch table at shows" },
  { label: "Blues in the Schools", value: "Blues in the Schools" },
];

const VALUES: VolunteerValues = {
  name: "Jo Ames",
  email: "jo.ames@example.com",
  helpWith: ["Blues in the Schools"],
  note: "Thursdays work.",
};

function answering(state: VolunteerState) {
  return vi.fn(async (): Promise<VolunteerState> => state);
}

const field = (label: string) => screen.getByLabelText(label);
const box = (label: string) => screen.getByRole("checkbox", { name: label });
const signUp = () => fireEvent.click(screen.getByRole("button", { name: "Sign me up" }));

function fill(values: Partial<VolunteerValues>) {
  if (values.name !== undefined)
    fireEvent.change(field("Your name"), { target: { value: values.name } });
  if (values.email !== undefined)
    fireEvent.change(field("Your email address"), { target: { value: values.email } });
  if (values.note !== undefined)
    fireEvent.change(field("Anything else? (optional)"), { target: { value: values.note } });
  for (const label of values.helpWith ?? []) fireEvent.click(box(label));
}

describe("VolunteerForm", () => {
  it("asks for a name, an email address, the ways to help and a note, each labelled", () => {
    render(<VolunteerForm action={vi.fn()} helpWith={HELP_WITH} />);

    expect(field("Your name")).toBeRequired();
    expect(field("Your name")).toHaveAttribute("autocomplete", "name");
    expect(field("Your email address")).toHaveAttribute("type", "email");
    expect(field("Your email address")).toHaveAttribute("autocomplete", "email");
    expect(field("Your email address")).toHaveAccessibleDescription(
      "The volunteer coordinator replies to this address.",
    );
    const group = screen.getByRole("group", { name: "I can help with… (optional)" });
    expect(
      within(group)
        .getAllByRole("checkbox")
        .map((each) => each.getAttribute("value")),
    ).toEqual(HELP_WITH.map((option) => option.value));
    expect(box("Door / merch table at shows")).not.toBeChecked();
    expect(field("Anything else? (optional)")).not.toBeRequired();
    expect(field("Anything else? (optional)")).toHaveAccessibleDescription(
      "When you're free, other ways you'd like to help, or a question. Up to 1,000 characters.",
    );
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("leaves out the tick boxes when the page offers no ways to help", () => {
    render(<VolunteerForm action={vi.fn()} helpWith={[]} />);

    expect(screen.queryByRole("group")).not.toBeInTheDocument();
    expect(screen.queryAllByRole("checkbox")).toEqual([]);
    expect(field("Anything else? (optional)")).toBeInTheDocument();
  });

  it("hides the field that catches scripts from people, keyboards and screen readers", () => {
    const { container } = render(<VolunteerForm action={vi.fn()} helpWith={HELP_WITH} />);

    const trap = container.querySelector<HTMLInputElement>('input[name="website"]');
    expect(trap).not.toBeNull();
    expect(trap).toHaveAttribute("tabindex", "-1");
    expect(trap).toHaveAttribute("autocomplete", "off");
    expect(trap?.closest('[aria-hidden="true"]')).not.toBeNull();
    expect(screen.getAllByRole("textbox")).toHaveLength(3);
  });

  it("sends what was typed and ticked, says it went, and empties the form", async () => {
    const action = answering({
      status: "sent",
      message:
        "Thanks for signing up! Our volunteer coordinator will be in touch at jo.ames@example.com.",
    });
    render(<VolunteerForm action={action} helpWith={HELP_WITH} />);
    fill(VALUES);
    signUp();

    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        "Thanks for signing up! Our volunteer coordinator will be in touch at jo.ames@example.com.",
      ),
    );
    const [, sent] = action.mock.calls[0] as unknown as [VolunteerState, FormData];
    expect([...sent.entries()]).toEqual([
      ["name", "Jo Ames"],
      ["email", "jo.ames@example.com"],
      ["helpWith", "Blues in the Schools"],
      ["note", "Thursdays work."],
      ["website", ""],
    ]);
    expect(field("Your name")).toHaveValue("");
    expect(box("Blues in the Schools")).not.toBeChecked();
    expect(field("Anything else? (optional)")).toHaveValue("");
  });

  it("reads out a problem on its field, and keeps what was typed and ticked", async () => {
    const action = answering({
      status: "error",
      field: "email",
      message: VOLUNTEER_MESSAGES.emailInvalid,
      values: { ...VALUES, email: "jo.ames" },
    });
    render(<VolunteerForm action={action} helpWith={HELP_WITH} />);
    fill({ ...VALUES, email: "jo.ames" });
    signUp();

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(VOLUNTEER_MESSAGES.emailInvalid),
    );
    expect(field("Your email address")).toHaveAttribute("aria-invalid", "true");
    expect(field("Your email address")).toHaveValue("jo.ames");
    expect(field("Your name")).toHaveValue("Jo Ames");
    expect(box("Blues in the Schools")).toBeChecked();
    expect(box("Door / merch table at shows")).not.toBeChecked();
    expect(field("Anything else? (optional)")).toHaveValue("Thursdays work.");
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("reads out a failure that isn't a field's, without marking a field", async () => {
    render(
      <VolunteerForm
        action={answering({
          status: "error",
          field: null,
          message: VOLUNTEER_MESSAGES.unavailable,
          values: VALUES,
        })}
        helpWith={HELP_WITH}
      />,
    );
    fill(VALUES);
    signUp();

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(VOLUNTEER_MESSAGES.unavailable),
    );
    for (const label of ["Your name", "Your email address", "Anything else? (optional)"]) {
      expect(field(label)).not.toHaveAttribute("aria-invalid");
    }
    expect(field("Your email address")).toHaveValue("jo.ames@example.com");
  });

  it("says it's sending while it sends, and can't be sent twice meanwhile", async () => {
    let finish: (state: VolunteerState) => void = () => {};
    const action = vi.fn(() => new Promise<VolunteerState>((resolve) => (finish = resolve)));
    render(<VolunteerForm action={action} helpWith={HELP_WITH} />);
    fill(VALUES);
    signUp();

    const button = await screen.findByRole("button", { name: "Sending…" });
    expect(button).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(button);
    finish({ status: "sent", message: "Sent." });
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Sent."));
    expect(action).toHaveBeenCalledOnce();
  });
});
