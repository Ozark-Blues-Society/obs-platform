import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  POLL_INTERVAL_MS,
  POLL_TIMEOUT_MS,
  readBaseline,
  saveBaseline,
  type MembershipStatus,
} from "@/lib/join/thanks";
import { MembershipCheck, STATUS_PATH } from "./membership-check";

const MEMBER_ID = "00000000-0000-4000-8100-000000000001";
const NEVER_PAID: MembershipStatus = { level: null, expiresAt: null };
const ONE_YEAR = 365 * 24 * 60 * 60 * 1000;

/** The status route's answers, one per check; the last one repeats. */
function answer(...replies: (MembershipStatus | number | Error)[]) {
  const fetch = vi.fn(async () => {
    const reply = replies.length > 1 ? replies.shift()! : replies[0];
    if (reply instanceof Error) throw reply;
    return typeof reply === "number"
      ? Response.json({ error: "Sign in to check your membership." }, { status: reply })
      : Response.json(reply);
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

/** Lets the timers run for `ms`, with each check's answer read in between. */
async function wait(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

describe("MembershipCheck", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    window.sessionStorage.clear();
  });

  it("checks the member's status every few seconds and shows the membership once it's recorded", async () => {
    const expiresAt = new Date(Date.now() + ONE_YEAR).toISOString();
    const fetch = answer(NEVER_PAID, NEVER_PAID, { level: "artist", expiresAt });
    render(<MembershipCheck memberId={MEMBER_ID} atLoad={NEVER_PAID} />);
    const region = screen.getByRole("status");
    expect(region).toHaveTextContent("We’re checking for your payment");
    expect(fetch).not.toHaveBeenCalled();

    await wait(POLL_INTERVAL_MS);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(STATUS_PATH, { cache: "no-store" });
    expect(region).toHaveTextContent("We’re checking for your payment");

    await wait(POLL_INTERVAL_MS * 2);
    expect(fetch).toHaveBeenCalledTimes(3);
    // The same region, so screen readers announce the change where the member already is.
    expect(screen.getByRole("status")).toBe(region);
    expect(screen.getByRole("heading", { name: "Your membership is confirmed" })).toBeVisible();
    expect(region).toHaveTextContent(/Your Artist membership runs until \w+ \d+, \d{4}\./);
    expect(screen.getByRole("link", { name: "My Account" })).toHaveAttribute("href", "/account");

    // It stops checking.
    await wait(POLL_TIMEOUT_MS);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("waits for a renewal to move the end date on", async () => {
    const before = {
      level: "individual",
      expiresAt: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString(),
    } as const;
    const renewed = {
      level: "individual",
      expiresAt: new Date(Date.parse(before.expiresAt) + ONE_YEAR).toISOString(),
    } as const;
    const fetch = answer(before, renewed);
    render(<MembershipCheck memberId={MEMBER_ID} atLoad={before} />);
    await wait(POLL_INTERVAL_MS);
    expect(screen.getByRole("status")).toHaveTextContent("We’re checking for your payment");
    await wait(POLL_INTERVAL_MS);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("status")).toHaveTextContent("Your Individual membership runs until");
  });

  it("shows a payment recorded before Zeffy brought the member back at once, and forgets the saved membership", async () => {
    const fetch = answer(NEVER_PAID);
    const paid = {
      level: "individual",
      expiresAt: new Date(Date.now() + ONE_YEAR).toISOString(),
    } as const;
    // The Join page saved the membership as it was; by now the webhook has recorded the payment.
    saveBaseline(window.sessionStorage, MEMBER_ID, NEVER_PAID, new Date());
    render(<MembershipCheck memberId={MEMBER_ID} atLoad={paid} />);
    await wait(0);
    expect(screen.getByRole("status")).toHaveTextContent("Your Individual membership runs until");
    expect(fetch).not.toHaveBeenCalled();
    expect(readBaseline(window.sessionStorage, MEMBER_ID, new Date())).toBeNull();
  });

  it("ignores a membership saved for someone else", async () => {
    const active = {
      level: "artist",
      expiresAt: new Date(Date.now() + ONE_YEAR).toISOString(),
    } as const;
    const fetch = answer(active);
    saveBaseline(
      window.sessionStorage,
      "00000000-0000-4000-8100-000000000099",
      NEVER_PAID,
      new Date(),
    );
    render(<MembershipCheck memberId={MEMBER_ID} atLoad={active} />);
    await wait(POLL_INTERVAL_MS * 2);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("status")).toHaveTextContent("We’re checking for your payment");
  });

  it("says the confirmation will come by email after about a minute, and stops", async () => {
    const fetch = answer(NEVER_PAID);
    render(<MembershipCheck memberId={MEMBER_ID} atLoad={NEVER_PAID} />);
    await wait(POLL_TIMEOUT_MS - 1);
    expect(screen.getByRole("status")).toHaveTextContent("We’re checking for your payment");
    const checks = fetch.mock.calls.length;
    expect(checks).toBeGreaterThanOrEqual(POLL_TIMEOUT_MS / POLL_INTERVAL_MS - 1);

    await wait(1);
    expect(
      screen.getByRole("heading", { name: "We’ll email you as soon as it’s confirmed." }),
    ).toBeVisible();
    await wait(POLL_TIMEOUT_MS);
    expect(fetch).toHaveBeenCalledTimes(checks);
  });

  it("keeps checking through failed requests", async () => {
    const expiresAt = new Date(Date.now() + ONE_YEAR).toISOString();
    const fetch = answer(new TypeError("Failed to fetch"), 503, { level: "sponsor", expiresAt });
    render(<MembershipCheck memberId={MEMBER_ID} atLoad={NEVER_PAID} />);
    await wait(POLL_INTERVAL_MS * 3);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(screen.getByRole("status")).toHaveTextContent("Your Sponsor membership runs until");
  });

  it("gives up at once when the member has signed out", async () => {
    const fetch = answer(401);
    render(<MembershipCheck memberId={MEMBER_ID} atLoad={NEVER_PAID} />);
    await wait(POLL_INTERVAL_MS);
    expect(screen.getByRole("status")).toHaveTextContent(
      "We’ll email you as soon as it’s confirmed.",
    );
    await wait(POLL_TIMEOUT_MS);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("stops checking when the page goes away", async () => {
    const fetch = answer(NEVER_PAID);
    const { unmount } = render(<MembershipCheck memberId={MEMBER_ID} atLoad={NEVER_PAID} />);
    await wait(POLL_INTERVAL_MS);
    unmount();
    await wait(POLL_TIMEOUT_MS);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  // A refresh of the page (Sanity Live refreshes it when editors publish, and every 30 seconds
  // after a "goaway") renders it again, with the membership as the server reads it then.

  it("keeps a confirmation when the page is refreshed", async () => {
    const paid = {
      level: "artist",
      expiresAt: new Date(Date.now() + ONE_YEAR).toISOString(),
    } as const;
    const fetch = answer(paid);
    const { rerender } = render(<MembershipCheck memberId={MEMBER_ID} atLoad={NEVER_PAID} />);
    await wait(POLL_INTERVAL_MS);
    expect(screen.getByRole("status")).toHaveTextContent("Your Artist membership runs until");

    rerender(<MembershipCheck memberId={MEMBER_ID} atLoad={{ ...paid }} />);
    await wait(POLL_TIMEOUT_MS * 2);
    expect(screen.getByRole("status")).toHaveTextContent("Your Artist membership runs until");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("still gives up after a minute when the page is refreshed while it checks", async () => {
    const fetch = answer(NEVER_PAID);
    const { rerender } = render(<MembershipCheck memberId={MEMBER_ID} atLoad={NEVER_PAID} />);
    await wait(POLL_TIMEOUT_MS / 2);
    rerender(<MembershipCheck memberId={MEMBER_ID} atLoad={{ ...NEVER_PAID }} />);
    await wait(POLL_TIMEOUT_MS / 2);
    expect(
      screen.getByRole("heading", { name: "We’ll email you as soon as it’s confirmed." }),
    ).toBeVisible();

    const checks = fetch.mock.calls.length;
    rerender(<MembershipCheck memberId={MEMBER_ID} atLoad={{ ...NEVER_PAID }} />);
    await wait(POLL_TIMEOUT_MS);
    expect(fetch).toHaveBeenCalledTimes(checks);
  });

  it("confirms a payment that a refresh shows before the next check", async () => {
    const paid = {
      level: "individual",
      expiresAt: new Date(Date.now() + ONE_YEAR).toISOString(),
    } as const;
    const fetch = answer(NEVER_PAID, paid);
    const { rerender } = render(<MembershipCheck memberId={MEMBER_ID} atLoad={NEVER_PAID} />);
    await wait(POLL_INTERVAL_MS);
    expect(fetch).toHaveBeenCalledTimes(1);

    // The webhook records the payment, and a refresh renders the page with it.
    rerender(<MembershipCheck memberId={MEMBER_ID} atLoad={paid} />);
    await wait(POLL_INTERVAL_MS);
    expect(screen.getByRole("status")).toHaveTextContent("Your Individual membership runs until");
  });
});
