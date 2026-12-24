import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  EMAIL_CHANGE_MESSAGES,
  EMAIL_CHANGE_PATH,
  type ConfirmEmailChangeState,
} from "@/lib/auth/email-change-state";
import { ConfirmEmailChangeForm } from "./confirm-email-change-form";

const TOKEN_HASH = "pkce_bbbe5edb8e194c16ef3d8e7db84281734180e6bae15c4d401faf5847";
const NEW_EMAIL = "hazel.blues@example.org";

type Action = (
  state: ConfirmEmailChangeState,
  formData: FormData,
) => Promise<ConfirmEmailChangeState>;

function answering(state: ConfirmEmailChangeState) {
  return vi.fn<Action>(async () => state);
}

/** Presses the button the way a member does: focus goes to it first. */
function press() {
  const button = screen.getByRole("button", { name: "Confirm the change" });
  button.focus();
  fireEvent.click(button);
  return button;
}

describe("ConfirmEmailChangeForm", () => {
  it("carries the link's token hash, and says what the button does", () => {
    const { container } = render(
      <ConfirmEmailChangeForm action={vi.fn()} tokenHash={TOKEN_HASH} />,
    );

    expect(container.querySelector('input[type="hidden"][name="token_hash"]')).toHaveValue(
      TOKEN_HASH,
    );
    const button = screen.getByRole("button", { name: "Confirm the change" });
    expect(button).not.toHaveAttribute("aria-disabled");
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("sends the token hash once, even when the button is pressed twice", async () => {
    let answer: (state: ConfirmEmailChangeState) => void = () => {};
    const action = vi.fn<Action>(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    render(<ConfirmEmailChangeForm action={action} tokenHash={TOKEN_HASH} />);

    const button = press();
    expect(await screen.findByRole("button", { name: "Confirming…" })).toBe(button);
    // Announced as unavailable, but not disabled: browsers take focus away from a disabled button.
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toBeEnabled();
    expect(button).toHaveFocus();
    fireEvent.click(button);

    expect(action).toHaveBeenCalledOnce();
    expect(action.mock.calls[0][1].get("token_hash")).toBe(TOKEN_HASH);
    await act(async () => answer({ status: "confirmed-one" }));
    expect(action).toHaveBeenCalledOnce();
  });

  it("after the first link, says the other one is still to use, and keeps focus on the button", async () => {
    const action = answering({ status: "confirmed-one" });
    render(<ConfirmEmailChangeForm action={action} tokenHash={TOKEN_HASH} />);

    const button = press();

    expect(await screen.findByText("That’s one of the two links.")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Now use the link in the other email, the one we sent to your other address.",
    );
    // Used: still there, so focus stays put, but unavailable. Another press would only say so.
    expect(button).toHaveAccessibleName("Link used");
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toHaveFocus();
    fireEvent.click(button);
    expect(action).toHaveBeenCalledOnce();
  });

  it("after the second link, names the new sign-in address and links to My Account", async () => {
    render(
      <ConfirmEmailChangeForm
        action={answering({ status: "changed", email: NEW_EMAIL })}
        tokenHash={TOKEN_HASH}
      />,
    );

    const button = press();

    expect(await screen.findByText("Your sign-in address has changed.")).toBeInTheDocument();
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent(`From now on, sign in with ${NEW_EMAIL}.`);
    expect(screen.getByRole("link", { name: "Go to My Account" })).toHaveAttribute(
      "href",
      "/account",
    );
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("says a used or expired link is used up, and how to ask again", async () => {
    render(
      <ConfirmEmailChangeForm action={answering({ status: "expired" })} tokenHash={TOKEN_HASH} />,
    );

    const button = press();

    expect(
      await screen.findByText("That link has expired or was already used."),
    ).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "If you’ve already used both, your address has changed",
    );
    expect(screen.getByRole("link", { name: "Change your sign-in email address" })).toHaveAttribute(
      "href",
      EMAIL_CHANGE_PATH,
    );
    expect(button).toHaveAttribute("aria-disabled", "true");
  });

  it("after a fault, says so in an alert and lets the member press again", async () => {
    const action = answering({
      status: "error",
      message: EMAIL_CHANGE_MESSAGES.confirmUnavailable,
    });
    render(<ConfirmEmailChangeForm action={action} tokenHash={TOKEN_HASH} />);

    press();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      EMAIL_CHANGE_MESSAGES.confirmUnavailable,
    );
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    const button = press();
    expect(button).toHaveAccessibleName(/Confirm/);
    await screen.findByRole("alert");
    expect(action).toHaveBeenCalledTimes(2);
  });
});
