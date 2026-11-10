// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { HostClassifier, type HostClass } from "../hostClassifier";

function assertClass(expected: HostClass, ...hosts: readonly string[]): void {
  const failures: string[] = [];
  for (const host of hosts) {
    const actual = HostClassifier.classify(host);
    if (actual !== expected)
      failures.push(`host '${host}': ${actual} != ${expected}`);
  }
  expect(failures).toEqual([]);
}

// Both sides of every boundary of the cleartext "private" set (ADR-0014, spec decision 5), decided from text only.

test("ipv4 rfc1918 ten slash eight", () => {
  assertClass("Public", "9.255.255.255", "11.0.0.0");
  assertClass("Private", "10.0.0.0", "10.0.0.1", "10.255.255.255");
});

test("ipv4 rfc1918 one seven two sixteen slash twelve", () => {
  assertClass("Public", "172.15.255.255", "172.32.0.0");
  assertClass("Private", "172.16.0.0", "172.20.1.1", "172.31.255.255");
});

test("ipv4 rfc1918 one nine two slash sixteen", () => {
  assertClass("Public", "192.167.255.255", "192.169.0.0");
  assertClass("Private", "192.168.0.0", "192.168.1.10", "192.168.255.255");
});

test("ipv4 link local", () => {
  assertClass("Public", "169.253.255.255", "169.255.0.0");
  assertClass("Private", "169.254.0.0", "169.254.255.255");
});

test("ipv4 loopback", () => {
  assertClass("Public", "126.255.255.255", "128.0.0.0");
  assertClass("Private", "127.0.0.0", "127.0.0.1", "127.255.255.255");
});

test("carrier grade nat is public because treating it as private would be a risk acceptance", () => {
  assertClass(
    "Public",
    "100.63.255.255",
    "100.64.0.0",
    "100.100.100.100",
    "100.127.255.255",
    "100.128.0.0",
  );
});

test("ordinary public ipv4", () => {
  assertClass(
    "Public",
    "8.8.8.8",
    "1.1.1.1",
    "203.0.113.5",
    "240.0.0.1",
    "254.255.255.254",
  );
});

test("ipv6 unique local fc slash seven", () => {
  assertClass("Public", "fbff:ffff:ffff:ffff:ffff:ffff:ffff:ffff", "fe00::1");
  assertClass(
    "Private",
    "fc00::",
    "fc00::1",
    "fd00::1",
    "fdff:ffff:ffff:ffff:ffff:ffff:ffff:ffff",
  );
});

test("ipv6 link local fe80 slash ten", () => {
  assertClass("Public", "fe7f:ffff::1", "fec0::1", "fe00::1");
  assertClass("Private", "fe80::1", "fe80::abcd:1", "febf:ffff:ffff:ffff::1");
});

test("ipv6 loopback", () => {
  assertClass("Private", "::1");
  assertClass("Public", "::2", "2001:db8::1", "2606:4700::1111");
});

test("ipv4 mapped ipv6 is classified by its ipv4 part", () => {
  // The canonical (hex) form a URL parser produces, and the dotted form.
  assertClass(
    "Private",
    "::ffff:a00:1",
    "::ffff:10.0.0.1",
    "::ffff:c0a8:1",
    "::ffff:7f00:1",
  );
  assertClass("Public", "::ffff:808:808", "::ffff:8.8.8.8");
});

test("hostnames ending in local or home arpa are private", () => {
  assertClass(
    "Private",
    "nas.local",
    "a.b.local",
    "nas.home.arpa",
    "x.y.home.arpa",
  );
  assertClass(
    "Public",
    "local.example.com",
    "home.arpa.example.com",
    "notlocal.example",
    "example.com",
  );
});

test("single label hostnames are private", () => {
  // The documented residual risk: a single-label name can in principle resolve publicly (ADR-0014).
  assertClass("Private", "jellyfin", "nas", "localhost", "local");
  assertClass("Public", "jellyfin.example");
});

test("numeric spellings other than strict dotted decimal are invalid", () => {
  assertClass(
    "Invalid",
    "127.1",
    "0x7f.1",
    "0x7f000001",
    "2130706433",
    "0177.0.0.1",
    "01.2.3.4",
    "1.2.3",
    "1.2.3.4.5",
    "256.1.1.1",
    "10.0.0.0x1",
  );
});

test("zero slash eight multicast and broadcast are invalid", () => {
  assertClass(
    "Invalid",
    "0.0.0.0",
    "0.1.2.3",
    "224.0.0.1",
    "239.255.255.255",
    "255.255.255.255",
  );
  assertClass("Public", "223.255.255.255");
});

test("unspecified and multicast ipv6 are invalid", () => {
  assertClass(
    "Invalid",
    "::",
    "ff02::1",
    "ff00::",
    "::ffff:0.0.0.0",
    "::ffff:e000:1",
  );
});

test("empty labels and empty hosts are invalid", () => {
  assertClass("Invalid", "", "a..b", ".a", "a.b.", "..");
});

test("a single label with a trailing dot is an absolute name and public", () => {
  // `ai.` is a top-level domain, not "a name on my network".
  assertClass("Public", "ai.", "jellyfin.", "nas.");
  assertClass("Invalid", "1.", "0x7f.");
});

test("names with characters a hostname cannot hold are invalid", () => {
  assertClass("Invalid", "<script>", "a b", "host@evil", "a/b", "ho%73t");
  assertClass("Invalid", "-a.example", "a-.example", "a".repeat(64));
  assertClass(
    "Public",
    "a_b.example",
    "xn--bcher-kva.example",
    "1password.example",
  );
  assertClass("Public", "a".repeat(63) + ".example");
  assertClass("Private", "a-b", "a".repeat(63));
});
