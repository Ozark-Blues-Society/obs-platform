import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { EMAIL_CHANGE_MESSAGES, type EmailChangeState } from "@/lib/auth/email-change-state";
import { ChangeEmailForm, SignInAgain } from "./change-email-form";

const CURRENT = "hazel.monroe@example.com";
const NEW_EMAIL = "hazel.blues@example.org";

type Action = (state: EmailChangeState, formData: FormData) => Promise<EmailChangeState>;

function answering(state: EmailChangeState) {
  return vi.fn<Action>(async () => state);
}

function submit(email: string) {
  fireEvent.change(screen.getByLabelText("New email address"), { target: { value: email } });
  fireEvent.click(screen.getByRole("button", { name: "Send the confirmation links" }));
}

describe("ChangeEmailForm", () => {
  it("shows the address the member signs in with, and says where the links go", () => {
    render(<ChangeEmailForm action={vi.fn()} current={CURRENT} />);

    expect(screen.getByText(CURRENT)).toBeInTheDocument();
    const field = screen.getByLabelText("New email address");
    expect(field).toHaveAttribute("type", "email");
    expect(field).toHaveAttribute("autocomplete", "email");
    expect(field).toHaveValue("");
    expect(field).not.toHaveAttribute("aria-invalid");
    expect(field).toHaveAccessibleDescription(EMAIL_CHANGE_MESSAGES.hint);
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("sends the new address, then says which two inboxes to check, and empties the field", async () => {
    const action = answering({ status: "sent", current: CURRENT, email: NEW_EMAIL });
    render(<ChangeEmailForm action={action} current={CURRENT} />);

    submit(NEW_EMAIL);

    expect(await screen.findByText("Check both inboxes.")).toBeInTheDocument();
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent(
      `We’ve emailed a confirmation link to ${CURRENT} and another to ${NEW_EMAIL}.`,
    );
    expect(status).toHaveTextContent(`Until then, keep signing in with ${CURRENT}.`);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(action).toHaveBeenCalledOnce();
    expect(action.mock.calls[0][1].get("email")).toBe(NEW_EMAIL);
    expect(screen.getByLabelText("New email address")).toHaveValue("");
  });

  it("shows a refusal on the field and keeps what was typed, to fix it", async () => {
    const action = answering({
      status: "error",
      email: NEW_EMAIL,
      message: EMAIL_CHANGE_MESSAGES.taken,
    });
    render(<ChangeEmailForm action={action} current={CURRENT} />);

    submit(NEW_EMAIL);

    expect(await screen.findByRole("alert")).toHaveTextContent(EMAIL_CHANGE_MESSAGES.taken);
    const field = screen.getByLabelText("New email address");
    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(field).toHaveAccessibleDescription(
      `${EMAIL_CHANGE_MESSAGES.hint} ${EMAIL_CHANGE_MESSAGES.taken}`,
    );
    expect(field).toHaveValue(NEW_EMAIL);
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("asks a member whose sign-in is too old to sign in again, with a link back here", async () => {
    const action = answering({ status: "sign-in-again" });
    render(<ChangeEmailForm action={action} current={CURRENT} />);

    submit(NEW_EMAIL);

    const status = screen.getByRole("status");
    expect(await within(status).findByText(EMAIL_CHANGE_MESSAGES.signInAgain)).toBeInTheDocument();
    expect(within(status).getByRole("link", { name: "Sign in again" })).toHaveAttribute(
      "href",
      "/sign-in?next=%2Faccount%2Femail",
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByText("Check both inboxes.")).not.toBeInTheDocument();
  });

  it("reads out the same problem again when the next try fails the same way", async () => {
    const action = answering({
      status: "error",
      email: CURRENT,
      message: EMAIL_CHANGE_MESSAGES.same,
    });
    render(<ChangeEmailForm action={action} current={CURRENT} />);

    submit(CURRENT);
    const first = await screen.findByRole("alert");
    submit(CURRENT);

    // A new alert, which screen readers read out. The same one, unchanged, is read out by nobody.
    await waitFor(() => expect(screen.getByRole("alert")).not.toBe(first));
    expect(screen.getByRole("alert")).toHaveTextContent(EMAIL_CHANGE_MESSAGES.same);
    expect(action).toHaveBeenCalledTimes(2);
  });

  it("keeps the button focused while sending, and ignores another press", async () => {
    let answer: (state: EmailChangeState) => void = () => {};
    const action = vi.fn<Action>(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    render(<ChangeEmailForm action={action} current={CURRENT} />);
    const button = screen.getByRole("button", { name: "Send the confirmation links" });

    button.focus();
    submit(NEW_EMAIL);
    expect(await screen.findByRole("button", { name: "Sending…" })).toBe(button);
    // Announced as unavailable, but not disabled: browsers take focus away from a disabled button.
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toBeEnabled();
    expect(button).toHaveFocus();
    fireEvent.click(button);

    await act(async () => answer({ status: "sent", current: CURRENT, email: NEW_EMAIL }));
    expect(await screen.findByText("Check both inboxes.")).toBeInTheDocument();
    expect(action).toHaveBeenCalledOnce();
    expect(button).toHaveFocus();
  });
});

describe("SignInAgain", () => {
  it("says why and links to the sign-in page, which brings the member back here", () => {
    render(<SignInAgain />);

    expect(screen.getByText(EMAIL_CHANGE_MESSAGES.signInAgain)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Sign in again" })).toHaveAttribute(
      "href",
      "/sign-in?next=%2Faccount%2Femail",
    );
  });
});
