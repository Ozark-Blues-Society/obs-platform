// @vitest-environment node
import { describe, expect, it } from "vitest";
import { clientAddress, clientNetwork, limitNetwork } from "./client-address";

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

describe("clientNetwork", () => {
  it("gives the network of the address the host's proxy gives", () => {
    expect(clientNetwork(new Headers({ "x-nf-client-connection-ip": " 203.0.113.7 " }))).toBe(
      "203.0.113.7",
    );
    expect(clientNetwork(new Headers({ "x-nf-client-connection-ip": " 2001:DB8:1:2::7 " }))).toBe(
      "2001:db8:1:2::/64",
    );
    expect(clientNetwork(new Headers({ "x-real-ip": "::ffff:203.0.113.8" }))).toBe("203.0.113.8");
    expect(clientNetwork(new Headers({ "x-forwarded-for": "2001:db8:1:2::7" }))).toBeNull();
    expect(clientNetwork(new Headers())).toBeNull();
  });
});

describe("limitNetwork", () => {
  it("counts an IPv4 address as it is", () => {
    expect(limitNetwork("203.0.113.7")).toBe("203.0.113.7");
    expect(limitNetwork("192.0.2.255")).toBe("192.0.2.255");
  });

  it.each([
    ["full", "2001:0db8:0001:0002:0003:0004:0005:0006", "2001:db8:1:2::/64"],
    ["leading zeros left out", "2001:db8:1:2:3:4:5:6", "2001:db8:1:2::/64"],
    ["compressed after the first 64 bits", "2001:db8:1:2::7", "2001:db8:1:2::/64"],
    ["compressed to the end", "2001:db8:1:2::", "2001:db8:1:2::/64"],
    ["compressed inside the first 64 bits", "2001:db8::2:3:4:5", "2001:db8:0:0::/64"],
    ["compressed across the middle", "2001:db8:1::5", "2001:db8:1:0::/64"],
    ["compressed from the start", "::2:3:4:5:6", "0:0:0:2::/64"],
    ["upper case", "2001:DB8:A:B:C:D:E:F", "2001:db8:a:b::/64"],
    ["mixed case and compressed", "2001:Db8:A:b::F", "2001:db8:a:b::/64"],
    ["ending in a dotted IPv4 part", "2001:db8:1:2:3:4:192.0.2.1", "2001:db8:1:2::/64"],
    ["compressed and ending in a dotted IPv4 part", "2001:db8:1:2::192.0.2.1", "2001:db8:1:2::/64"],
    ["the loopback address", "::1", "0:0:0:0::/64"],
    [
      "ffff where an IPv4-mapped address has it",
      "2001:db8:1:2:0:ffff:c000:201",
      "2001:db8:1:2::/64",
    ],
    ["almost IPv4-mapped", "::1:ffff:c000:201", "0:0:0:0::/64"],
  ])("counts an IPv6 address by its first 64 bits: %s", (_form, address, network) => {
    expect(limitNetwork(address)).toBe(network);
  });

  it("puts every address of one /64 in one network, and two /64s in two", () => {
    const first = ["2001:db8:1:2::1", "2001:db8:1:2:ffff:ffff:ffff:ffff", "2001:DB8:1:2:A::B"];
    expect(new Set(first.map(limitNetwork))).toEqual(new Set(["2001:db8:1:2::/64"]));
    expect(limitNetwork("2001:db8:1:3::1")).toBe("2001:db8:1:3::/64");
    expect(limitNetwork("2001:db8:1:1:ffff:ffff:ffff:ffff")).toBe("2001:db8:1:1::/64");
  });

  it.each([
    ["dotted", "::ffff:192.0.2.1"],
    ["dotted, upper case", "::FFFF:192.0.2.1"],
    ["dotted, written out in full", "0:0:0:0:0:ffff:192.0.2.1"],
    ["in hex", "::ffff:c000:201"],
    ["in hex with leading zeros, upper case", "0000:0000:0000:0000:0000:FFFF:C000:0201"],
  ])("counts an IPv4 address written as IPv6 as the IPv4 address: %s", (_form, address) => {
    expect(limitNetwork(address)).toBe("192.0.2.1");
  });

  it.each([
    ["a zone id", "fe80::1%eth0"],
    ["a zone id, upper case", "FE80::1%Eth0"],
    ["a numbered zone id", "fe80::1%1"],
    ["two '::'", "2001:db8::1::2"],
    ["three colons", "2001:db8:::1"],
    ["a colon at the start", ":2001:db8:1:2:3:4:5:6"],
    ["a colon at the end", "2001:db8:1:2:3:4:5:6:"],
    ["seven groups and no '::'", "2001:db8:1:2:3:4:5"],
    ["nine groups", "2001:db8:1:2:3:4:5:6:7"],
    ["eight groups and a '::'", "2001:db8:1:2::3:4:5:6"],
    ["a group of five digits", "2001:db8:1:12345::"],
    ["a letter that isn't hex", "2001:db8:1:g::"],
    ["a dotted part too many", "2001:db8:1:2:3:4:5:192.0.2.1"],
    ["a dotted part that isn't last", "::192.0.2.1:1"],
    ["a dotted part out of range", "::ffff:192.0.2.256"],
    ["a dotted part with three numbers", "::ffff:192.0.2"],
    ["a dotted part with a leading zero", "::ffff:192.0.2.01"],
    ["a dotted part with a dot at the end", "::ffff:192.0.2.1."],
    ["brackets", "[2001:db8:1:2::7]"],
    ["a prefix length", "2001:db8:1:2::/64"],
    ["an IPv4 address with a port", "203.0.113.7:443"],
    ["a name", "localhost"],
    ["words", "not an address"],
  ])("counts anything else as it is: %s", (_form, text) => {
    expect(limitNetwork(text)).toBe(text);
  });
});
