// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

/**
 * What a host is, for the cleartext policy: `Private` (on the local network by its text alone), `Public` (any other
 * valid host) or `Invalid` (not usable as a server).
 */
export const HOST_CLASSES = ["Private", "Public", "Invalid"] as const;

export type HostClass = (typeof HOST_CLASSES)[number];

const BYTE_BITS = 8;
const BYTE_MASK = 0xff;
const IPV4_BYTES = 4;
const IPV6_GROUPS = 8;
const IPV6_GROUP_MAX = 0xffff;
const MAPPED_ZERO_BYTES = 10;
const MAPPED_MARKER_BYTES = 2;

const NUMERIC_LABEL = /^(?:[0-9]+|0[xX][0-9a-fA-F]*)$/;
const DECIMAL_OCTET = /^(?:0|[1-9][0-9]{0,2})$/;
const HOST_LABEL = /^[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?$/i;
const HEX_GROUP = /^[0-9a-fA-F]{1,4}$/;

/** An address range: the leading `prefix` bits of `network` (4 or 16 bytes) must match. */
class Cidr {
  constructor(
    private readonly network: readonly number[],
    private readonly prefix: number,
  ) {}

  contains(candidate: readonly number[]): boolean {
    if (candidate.length !== this.network.length) return false;
    for (let index = 0; index < this.network.length; index++) {
      const bits = Math.min(
        Math.max(this.prefix - index * BYTE_BITS, 0),
        BYTE_BITS,
      );
      const difference = this.network[index] ^ candidate[index];
      if (difference >> (BYTE_BITS - bits) !== 0) return false;
    }
    return true;
  }
}

function parseCidr(text: string): Cidr {
  const separator = text.indexOf("/");
  const parsed = parseHost(text.slice(0, separator));
  if (parsed.kind !== "address") throw new Error("A CIDR needs an address");
  return new Cidr(parsed.bytes, Number.parseInt(text.slice(separator + 1), 10));
}

type ParsedHost =
  | { readonly kind: "address"; readonly bytes: readonly number[] }
  | { readonly kind: "name" }
  | { readonly kind: "malformed" };

/** Reads a host's text as an IPv4 or IPv6 address (as bytes), as some other kind of name, or as malformed. */
function parseHost(host: string): ParsedHost {
  if (host.length === 0) return { kind: "malformed" };
  if (host.includes(":")) {
    const bytes = ipv6Bytes(host);
    return bytes === null ? { kind: "malformed" } : { kind: "address", bytes };
  }
  return dottedHost(host);
}

// The last label decides, as in inet_aton: a numeric last label makes the whole name an address.
function dottedHost(host: string): ParsedHost {
  const bare = host.endsWith(".") ? host.slice(0, host.length - 1) : host;
  // One trailing dot on a single label (`ai.`) makes an absolute name, which is not "a name on my network".
  const absolute = host.endsWith(".") && bare.length > 0 && !bare.includes(".");
  const labels = absolute ? [bare] : host.split(".");
  for (const label of labels) {
    if (!HOST_LABEL.test(label)) return { kind: "malformed" };
  }
  const last = labels[labels.length - 1];
  if (!NUMERIC_LABEL.test(last)) return { kind: "name" };
  const octets = strictIpv4(labels);
  return octets === null
    ? { kind: "malformed" }
    : { kind: "address", bytes: octets };
}

/** Four decimal octets without leading zeros, each at most 255; anything else is null. */
function strictIpv4(labels: readonly string[]): readonly number[] | null {
  if (labels.length !== IPV4_BYTES) return null;
  const octets: number[] = [];
  for (const label of labels) {
    if (!DECIMAL_OCTET.test(label)) return null;
    octets.push(Number.parseInt(label, 10));
  }
  for (const octet of octets) if (octet > BYTE_MASK) return null;
  return octets;
}

function ipv6Bytes(text: string): readonly number[] | null {
  const halves = text.split("::");
  const head = ipv6Groups(halves[0]);
  const tail = halves.length === 2 ? ipv6Groups(halves[1]) : [];
  if (head === null || tail === null || halves.length > 2) return null;
  let resolved: readonly number[] | null;
  if (halves.length === 1) {
    resolved = head.length === IPV6_GROUPS ? head : null;
  } else if (head.length + tail.length < IPV6_GROUPS) {
    const zeros = Array.from(
      { length: IPV6_GROUPS - head.length - tail.length },
      () => 0,
    );
    resolved = [...head, ...zeros, ...tail];
  } else {
    resolved = null;
  }
  if (resolved === null) return null;
  const bytes: number[] = [];
  for (const group of resolved) {
    bytes.push(group >> BYTE_BITS, group & BYTE_MASK);
  }
  return bytes;
}

// 16-bit groups, the last two possibly written as a dotted IPv4.
function ipv6Groups(text: string): readonly number[] | null {
  const parts = text.length === 0 ? [] : text.split(":");
  const decoded: (readonly number[] | null)[] = [];
  for (let index = 0; index < parts.length; index++) {
    const part = parts[index];
    if (index === parts.length - 1 && part.includes(".")) {
      const octets = strictIpv4(part.split("."));
      decoded.push(octets === null ? null : pairsOf(octets));
    } else if (HEX_GROUP.test(part)) {
      decoded.push([Number.parseInt(part, 16)]);
    } else {
      decoded.push(null);
    }
  }
  const groups: number[] = [];
  for (const group of decoded) {
    if (group === null) return null;
    for (const value of group) groups.push(value);
  }
  for (const value of groups) if (value > IPV6_GROUP_MAX) return null;
  return groups;
}

function pairsOf(octets: readonly number[]): readonly number[] {
  return [
    (octets[0] << BYTE_BITS) | octets[1],
    (octets[2] << BYTE_BITS) | octets[3],
  ];
}

/** The IPv4 bytes of an IPv4 address or of an IPv4-mapped IPv6 one (`::ffff:a.b.c.d`), else null. */
function ipv4OfBytes(bytes: readonly number[]): readonly number[] | null {
  if (bytes.length === IPV4_BYTES) return bytes;
  if (isMapped(bytes)) return bytes.slice(MAPPED_ZERO_BYTES);
  return null;
}

function isMapped(bytes: readonly number[]): boolean {
  if (bytes.length !== IPV6_GROUPS * 2) return false;
  for (let index = 0; index < MAPPED_ZERO_BYTES; index++) {
    if (bytes[index] !== 0) return false;
  }
  for (let index = 0; index < MAPPED_MARKER_BYTES; index++) {
    if (bytes[MAPPED_ZERO_BYTES + index] !== BYTE_MASK) return false;
  }
  return true;
}

// Never usable as a server: this-network, multicast, broadcast; the IPv6 unspecified and multicast ranges.
const INVALID_V4 = ["0.0.0.0/8", "224.0.0.0/4", "255.255.255.255/32"].map(
  parseCidr,
);
const INVALID_V6 = ["::/128", "ff00::/8"].map(parseCidr);

// RFC 1918, link-local and loopback; IPv6 unique-local, link-local and loopback. Not 100.64.0.0/10.
const PRIVATE_V4 = [
  "10.0.0.0/8",
  "172.16.0.0/12",
  "192.168.0.0/16",
  "169.254.0.0/16",
  "127.0.0.0/8",
].map(parseCidr);
const PRIVATE_V6 = ["fc00::/7", "fe80::/10", "::1/128"].map(parseCidr);

function classifyName(host: string): HostClass {
  // `ai.` has a dot only as the root label: absolute, so public. `nas` alone is single-label.
  if (!host.includes(".")) return "Private";
  if (host.endsWith(".local") || host.endsWith(".home.arpa")) return "Private";
  return "Public";
}

function classifyAddress(bytes: readonly number[]): HostClass {
  const ipv4 = ipv4OfBytes(bytes);
  const invalid = ipv4 === null ? INVALID_V6 : INVALID_V4;
  const privateRanges = ipv4 === null ? PRIVATE_V6 : PRIVATE_V4;
  const address = ipv4 === null ? bytes : ipv4;
  if (invalid.some((range) => range.contains(address))) return "Invalid";
  if (privateRanges.some((range) => range.contains(address))) return "Private";
  return "Public";
}

/**
 * Classifies a host from its text only, never from DNS (a resolver an attacker may influence would make the policy
 * depend on the attacker). The input is the canonical host a URL parser produces: lower-case, an IPv6 literal
 * without brackets, no trailing dot. An IPv4-mapped IPv6 literal is classified by its IPv4 part. Carrier-grade NAT
 * (100.64/10) is public on purpose: treating it as private would be a risk acceptance.
 */
export function classifyHost(host: string): HostClass {
  const parsed = parseHost(host);
  switch (parsed.kind) {
    case "malformed":
      return "Invalid";
    case "name":
      return classifyName(host);
    case "address":
      return classifyAddress(parsed.bytes);
  }
}

export function isPrivateHost(host: string): boolean {
  return classifyHost(host) === "Private";
}

export const HostClassifier = {
  classify: classifyHost,
  isPrivate: isPrivateHost,
} as const;
