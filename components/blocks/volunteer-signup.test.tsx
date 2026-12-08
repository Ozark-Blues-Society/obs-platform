import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { HelpOption } from "@/lib/volunteer/signup-state";
import { VolunteerSignup } from "./volunteer-signup";

const mocks = vi.hoisted(() => ({
  open: true,
  connection: vi.fn(async () => {}),
  volunteerSignupAction: vi.fn((offered: readonly string[], path: string) => {
    const action = async () => ({ status: "idle" as const });
    return Object.assign(action, { offered, path });
  }),
}));
vi.mock("next/server", () => ({ connection: mocks.connection }));
vi.mock("@/sanity/content/volunteer-coordinator", () => ({
  volunteerSignupsOpen: async () => mocks.open,
}));
vi.mock("@/lib/volunteer/signup", () => ({ volunteerSignupAction: mocks.volunteerSignupAction }));

const HELP_WITH: HelpOption[] = [
  // In a preview, the words people read carry edit markers; the form sends them without.
  { label: "Blues in the Schools\u200b", value: "Blues in the Schools" },
  { label: "Festival setup & teardown", value: "Festival setup & teardown" },
];

const block = (props: Partial<Parameters<typeof VolunteerSignup>[0]> = {}) =>
  VolunteerSignup({
    id: "f1",
    heading: "Volunteer with us",
    intro: "Sign-ups go to the volunteer coordinator.",
    helpWith: HELP_WITH,
    path: "/about-and-volunteer",
    ...props,
  });

beforeEach(() => {
  mocks.open = true;
  mocks.connection.mockClear();
  mocks.volunteerSignupAction.mockClear();
});

describe("VolunteerSignup", () => {
  it("shows the block's heading and introduction, then the form, sealed with the page's ways to help", async () => {
    render(await block());

    const section = screen.getByRole("region", { name: "Volunteer with us" });
    expect(section).toHaveTextContent("Sign-ups go to the volunteer coordinator.");
    expect(screen.getByRole("heading", { level: 2, name: "Volunteer with us" })).toHaveAttribute(
      "id",
      "f1-heading",
    );
    expect(screen.getByRole("button", { name: "Sign me up" })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Blues in the Schools\u200b" })).toHaveAttribute(
      "value",
      "Blues in the Schools",
    );
    expect(mocks.volunteerSignupAction).toHaveBeenCalledExactlyOnceWith(
      ["Blues in the Schools", "Festival setup & teardown"],
      "/about-and-volunteer",
    );
    // The Server Function seals in the moment the page was made: at request time.
    expect(mocks.connection).toHaveBeenCalled();
  });

  it("is named for screen readers without a heading", async () => {
    render(await block({ heading: undefined, intro: undefined }));

    expect(screen.getByRole("region", { name: "Volunteer sign-up" })).toBeInTheDocument();
    expect(screen.queryByRole("heading")).not.toBeInTheDocument();
  });

  it("shows a marked placeholder, and no form, until sign-ups have somewhere to go", async () => {
    mocks.open = false;
    render(await block());

    expect(screen.getByRole("region", { name: "Volunteer with us" })).toHaveTextContent(
      "PlaceholderOnline volunteer sign-up opens soon. The form appears here once the Society has set up where sign-ups go.",
    );
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(mocks.volunteerSignupAction).not.toHaveBeenCalled();
  });
});
