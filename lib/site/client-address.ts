/**
 * The visitor's network address, as Netlify (x-nf-client-connection-ip) or another host's proxy
 * (x-real-ip) gives it, or null. x-forwarded-for isn't used: its first entry is whatever the
 * visitor sent. The public forms' daily limits count by its network (clientNetwork() below): the
 * classifieds' messages (lib/listings/contact.ts) and the newsletter signup box
 * (lib/newsletter/signup.ts).
 *
 * Netlify sets x-nf-client-connection-ip itself, to the address the connection came from, in place
 * of any value the visitor sent, on the requests its functions serve (Server Functions run there).
 * A host that doesn't set it (Vercel, CLAUDE.md's fallback, is one) passes on whatever the visitor
 * sends, so one visitor could pass for many networks: on such a host, read its own header here
 * first.
 */
export function clientAddress(requestHeaders: Headers): string | null {
  for (const name of ["x-nf-client-connection-ip", "x-real-ip"]) {
    const value = requestHeaders.get(name)?.trim();
    if (value) return value;
  }
  return null;
}

/** The network of clientAddress()'s address (limitNetwork()), or null. */
export function clientNetwork(requestHeaders: Headers): string | null {
  const address = clientAddress(requestHeaders);
  return address === null ? null : limitNetwork(address);
}

/**
 * The network a daily limit counts `address` by. Netlify answers over IPv6 as well as IPv4, and an
 * IPv6 visitor normally has a whole /64 (often a /56 or a /48) and can take a new address inside it
 * at will, so an IPv6 address counts by its first 64 bits, as "2001:db8:1:2::/64", however it's
 * written. An IPv4 address written as IPv6 (::ffff:192.0.2.1) counts as that IPv4 address: as a
 * /64, every such visitor would share one count. An IPv4 address, and anything else (an IPv6 zone
 * id such as fe80::1%eth0, garbage), counts as it is.
 */
export function limitNetwork(address: string): string {
  const groups = ipv6Groups(address);
  if (!groups) return address;
  const [g0, g1, g2, g3, g4, g5, g6, g7] = groups;
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0xffff) {
    return [g6 >> 8, g6 & 0xff, g7 >> 8, g7 & 0xff].join(".");
  }
  return `${[g0, g1, g2, g3].map((group) => group.toString(16)).join(":")}::/64`;
}

const HEX_GROUP = /^[0-9a-f]{1,4}$/i;
const IPV4 = /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;

/** The eight 16-bit groups of the IPv6 address `text`, or null if it isn't one. */
function ipv6Groups(text: string): number[] | null {
  const lastColon = text.lastIndexOf(":");
  if (lastColon < 0) return null;
  // It may end in a dotted IPv4 address (::ffff:192.0.2.1), which stands for its last two groups.
  let hex = text;
  const end = text.slice(lastColon + 1);
  if (IPV4.test(end)) {
    const [a, b, c, d] = end.split(".").map(Number);
    const pair = [(a << 8) | b, (c << 8) | d].map((group) => group.toString(16)).join(":");
    hex = text.slice(0, lastColon + 1) + pair;
  }
  // "::" stands for one or more groups of zeros, once at most.
  const halves = hex.split("::");
  if (halves.length > 2) return null;
  const [head, tail = []] = halves.map((half) => (half === "" ? [] : half.split(":")));
  if (![...head, ...tail].every((group) => HEX_GROUP.test(group))) return null;
  const given = head.length + tail.length;
  if (halves.length === 1 ? given !== 8 : given > 7) return null;
  return [...head, ...Array<string>(8 - given).fill("0"), ...tail].map((group) =>
    Number.parseInt(group, 16),
  );
}
