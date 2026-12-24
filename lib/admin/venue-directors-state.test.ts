import { describe, expect, it } from "vitest";
import {
  VENUE_DIRECTOR_MESSAGES,
  VENUE_ID,
  addProblem,
  addedMessage,
  parseVenueRemoval,
  removeLabel,
  removeProblem,
  removedMessage,
  venueRemovalValue,
} from "./venue-directors-state";

const GRACE_ID = "00000000-0000-4000-8100-000000000027";

describe("venue director messages", () => {
  it("say who now directs which venue, and when they can't act on it yet", () => {
    expect(addedMessage("Grace Holloway", "The Riverside Tap", true)).toBe(
      "Grace Holloway now directs The Riverside Tap.",
    );
    expect(addedMessage("Kelly Ward", "The Riverside Tap", false)).toBe(
      "Kelly Ward now directs The Riverside Tap. They can add events there once they have an " +
        "active Business or Sponsor membership.",
    );
    expect(removedMessage("Grace Holloway", "The Riverside Tap")).toBe(
      "Grace Holloway no longer directs The Riverside Tap.",
    );
    expect(removedMessage("Grace Holloway", null)).toBe(
      "Grace Holloway no longer directs that venue.",
    );
  });

  it("explain each refusal from the database", () => {
    const duplicate = { code: "23505", message: "duplicate key value" };
    expect(addProblem(duplicate, "Grace Holloway", "The Riverside Tap")).toBe(
      "Grace Holloway already directs The Riverside Tap.",
    );
    expect(addProblem({ code: "23503" }, "Grace Holloway", "The Riverside Tap")).toBe(
      VENUE_DIRECTOR_MESSAGES.noAccount,
    );
    expect(addProblem({ code: "42501" }, "Grace Holloway", "The Riverside Tap")).toBe(
      VENUE_DIRECTOR_MESSAGES.notAdmin,
    );
    expect(addProblem({ code: "23514" }, "Grace Holloway", "The Riverside Tap")).toBe(
      VENUE_DIRECTOR_MESSAGES.unavailable,
    );
    expect(removeProblem({ code: "42501" })).toBe(VENUE_DIRECTOR_MESSAGES.notAdmin);
    expect(removeProblem({ code: "53300" })).toBe(VENUE_DIRECTOR_MESSAGES.unavailable);
  });

  it("name the person and the venue on each Remove button", () => {
    expect(removeLabel("Grace Holloway", "The Riverside Tap")).toBe(
      "Remove Grace Holloway as director of The Riverside Tap",
    );
    expect(removeLabel("Grace Holloway", null)).toBe(
      "Remove Grace Holloway as director of the deleted venue",
    );
  });
});

describe("VENUE_ID", () => {
  it("accepts a published Sanity document ID, as the table does, and no draft or version", () => {
    for (const id of [
      "fixture-venue-riverside-tap",
      "3f0c1e9a-2b4d-4e8f-9a7b-1c2d3e4f5a6b",
      "_x",
    ]) {
      expect(VENUE_ID.test(id), id).toBe(true);
    }
    for (const id of ["", "drafts.venue-mill", "versions.r1.venue-mill", "-venue", "a b", "a:b"]) {
      expect(VENUE_ID.test(id), id).toBe(false);
    }
    expect(VENUE_ID.test("a".repeat(128))).toBe(true);
    expect(VENUE_ID.test("a".repeat(129))).toBe(false);
  });
});

describe("venue removal values", () => {
  it("read back what the Remove button sends", () => {
    const value = venueRemovalValue(GRACE_ID, "fixture-venue-riverside-tap");
    expect(value).toBe(`${GRACE_ID}:fixture-venue-riverside-tap`);
    expect(parseVenueRemoval(value)).toEqual({
      profileId: GRACE_ID,
      venueId: "fixture-venue-riverside-tap",
    });
  });

  it.each([
    ["nothing", null],
    ["a file", new File([], "x")],
    ["no venue", `${GRACE_ID}:`],
    ["no member", ":fixture-venue-riverside-tap"],
    ["a member that isn't an ID", "everyone:fixture-venue-riverside-tap"],
    ["a draft", `${GRACE_ID}:drafts.fixture-venue-riverside-tap`],
    ["an extra part", `${GRACE_ID}:fixture-venue-riverside-tap:more`],
  ])("refuse %s", (_case, value) => {
    expect(parseVenueRemoval(value)).toBeNull();
  });
});
