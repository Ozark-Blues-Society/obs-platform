// @vitest-environment node
import { describe, expect, it } from "vitest";
import { clientAddress } from "./client-address";

describe("clientAddress", () => {
  it("takes the address the host's proxy gives, never the visitor's own x-forwarded-for", () => {
    expect(clientAddress(new Headers({ "x-nf-client-connection-ip": " 203.0.113.7 " }))).toBe(
      "203.0.113.7",
    );
    expect(clientAddress(new Headers({ "x-real-ip": "203.0.113.8" }))).toBe("203.0.113.8");
    expect(clientAddress(new Headers({ "x-forwarded-for": "198.51.100.1, 203.0.113.9" }))).toBe(
      null,
    );
    expect(clientAddress(new Headers())).toBeNull();
  });
});
