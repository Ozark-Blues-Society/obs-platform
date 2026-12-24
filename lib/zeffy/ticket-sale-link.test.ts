// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  eventTicketSale,
  isOnZeffy,
  isTicketSaleUrl,
  ticketSaleDatesText,
} from "./ticket-sale-link";

describe("isTicketSaleUrl", () => {
  it("takes a whole https web address", () => {
    expect(isTicketSaleUrl("https://www.zeffy.com/en-US/ticketing/winter-blues-weekend")).toBe(
      true,
    );
    expect(isTicketSaleUrl("https://zeffy.com/en-CA/event/annual-gala-2025")).toBe(true);
  });

  it.each([
    ["http, not https", "http://www.zeffy.com/en-US/ticketing/x"],
    ["no scheme", "www.zeffy.com/en-US/ticketing/x"],
    ["spaces around it", " https://www.zeffy.com/x"],
    ["a name and password in it", "https://user:pw@www.zeffy.com/x"],
    ["a host without a dot", "https://localhost/x"],
    ["another scheme", "javascript:alert(1)"],
    ["nothing", ""],
  ])("refuses %s", (_, url) => {
    expect(isTicketSaleUrl(url)).toBe(false);
  });
});

describe("isOnZeffy", () => {
  it("knows Zeffy's own website, and nothing that only looks like it", () => {
    expect(isOnZeffy("https://www.zeffy.com/en-US/ticketing/x")).toBe(true);
    expect(isOnZeffy("https://zeffy.com/x")).toBe(true);
    expect(isOnZeffy("https://notzeffy.com/x")).toBe(false);
    expect(isOnZeffy("https://www.zeffy.com.example.com/x")).toBe(false);
    expect(isOnZeffy("https://example.com/zeffy.com")).toBe(false);
    expect(isOnZeffy("not a web address")).toBe(false);
  });
});

describe("ticketSaleDatesText", () => {
  it("writes each date in Central Time, whatever the time of day", () => {
    // 8 PM on January 15 in Fayetteville is 2 AM on January 16 in UTC.
    expect(ticketSaleDatesText(["2027-01-16T02:00:00.000Z"])).toBe("Jan 15, 2027");
    expect(ticketSaleDatesText(["2027-01-16T02:00:00.000Z", "2027-01-17T02:00:00.000Z"])).toBe(
      "Jan 15, 2027 · Jan 16, 2027",
    );
  });

  it("counts two showings on one day once, and says how many more dates there are", () => {
    const matineeAndEvening = ["2027-01-16T20:00:00.000Z", "2027-01-17T02:00:00.000Z"];
    expect(ticketSaleDatesText(matineeAndEvening)).toBe("Jan 16, 2027");
    const fiveNights = [1, 2, 3, 4, 5].map((day) => `2027-03-0${day}T01:00:00.000Z`);
    expect(ticketSaleDatesText(fiveNights)).toBe(
      "Feb 28, 2027 · Mar 1, 2027 · Mar 2, 2027 and 2 more dates",
    );
    expect(ticketSaleDatesText(fiveNights.slice(0, 4))).toBe(
      "Feb 28, 2027 · Mar 1, 2027 · Mar 2, 2027 and 1 more date",
    );
  });

  it("says when Zeffy has no dates", () => {
    expect(ticketSaleDatesText([])).toBe("No dates on Zeffy");
  });
});

describe("eventTicketSale", () => {
  const url = "https://www.zeffy.com/en-US/ticketing/winter-blues-weekend";
  const campaignId = "00000000-0000-4000-8300-010000000002";

  it("offers a ticket sale on Zeffy, with its campaign code for the prices", () => {
    expect(eventTicketSale(url, campaignId)).toEqual({ url, campaignId });
  });

  it("offers a pasted address without prices: it has no campaign code", () => {
    expect(eventTicketSale(url, undefined)).toEqual({ url, campaignId: null });
    expect(eventTicketSale(url, "../payments")).toEqual({ url, campaignId: null });
  });

  it.each([
    ["no address", undefined],
    ["an address that isn't on Zeffy", "https://www.example.com/tickets"],
    ["an address that isn't https", "http://www.zeffy.com/en-US/ticketing/x"],
    ["something that isn't an address", "javascript:alert(1)"],
  ])("offers nothing for %s", (_, address) => {
    expect(eventTicketSale(address, campaignId)).toBeNull();
  });
});
