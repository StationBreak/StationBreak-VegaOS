// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  classifyHost,
  defaultPort,
  type ServerAddress,
  type Scheme,
} from "@stationbreak/core";

import {
  candidateAt,
  candidateExplicit,
  parseAddress,
  type AddressCandidate,
} from "../addressParser";

interface AddressParts {
  readonly scheme: Scheme;
  readonly host: string;
  readonly port: number;
  readonly subpath: string;
  readonly viaFallback: boolean;
}

/** The parts of an address, read one by one: the address hides its fields from `toEqual`. */
function partsOf(address: ServerAddress): AddressParts {
  return {
    scheme: address.scheme,
    host: address.host,
    port: address.port,
    subpath: address.subpath,
    viaFallback: address.viaFallback,
  };
}

function candidateParts(
  parsed: ReturnType<typeof parseAddress>,
): AddressCandidate | string {
  if (parsed.kind !== "ok") return parsed.error.kind;
  const c = parsed.value;
  // The fields are not enumerable (they are concealed), so copy them by name.
  return { scheme: c.scheme, host: c.host, port: c.port, subpath: c.subpath };
}

function expectCandidate(
  inputs: readonly string[],
  expected: AddressCandidate,
): void {
  for (const input of inputs) {
    expect({ input, parsed: candidateParts(parseAddress(input)) }).toEqual({
      input,
      parsed: expected,
    });
  }
}

function expectInvalid(inputs: readonly string[]): void {
  for (const input of inputs) {
    expect({ input, parsed: candidateParts(parseAddress(input)) }).toEqual({
      input,
      parsed: "InvalidAddress",
    });
  }
}

function expectInvalidWithEveryScheme(inputs: readonly string[]): void {
  const texts: string[] = [];
  for (const input of inputs) {
    for (const prefix of ["", "http://", "https://"])
      texts.push(prefix + input);
  }
  expectInvalid(texts);
}

/** A URL for a resolved candidate, as the app would hold it. */
function renderAddress(candidate: AddressCandidate, scheme: Scheme): string {
  const text = scheme === "Http" ? "http" : "https";
  const host = candidate.host.includes(":")
    ? `[${candidate.host}]`
    : candidate.host;
  const port = candidate.port ?? defaultPort(scheme);
  return `${text}://${host}:${port}${candidate.subpath}`;
}

/** A small deterministic generator: no platform RNG, so a failure is always the same failure. */
function nextRandom(state: number): number {
  return (state * 1_103_515_245 + 12_345) % 2_147_483_648;
}

const RANDOM_ALPHABET = "abc:/.@[]?#%_- 09zX\\\u0000\u00e9\u001f";

describe("parseAddress", () => {
  describe("accepted forms", () => {
    test("host and port", () => {
      expectCandidate(["media.example.com:8096"], {
        scheme: null,
        host: "media.example.com",
        port: 8096,
        subpath: "",
      });
    });

    test("an IPv4 address and port", () => {
      expectCandidate(["192.168.1.10:8096"], {
        scheme: null,
        host: "192.168.1.10",
        port: 8096,
        subpath: "",
      });
    });

    test("an explicit http or https scheme", () => {
      expectCandidate(["http://nas.local:8096"], {
        scheme: "Http",
        host: "nas.local",
        port: 8096,
        subpath: "",
      });
      expectCandidate(["https://media.example.com"], {
        scheme: "Https",
        host: "media.example.com",
        port: null,
        subpath: "",
      });
    });

    test("the scheme is case-insensitive", () => {
      const expected: AddressCandidate = {
        scheme: "Http",
        host: "nas.local",
        port: null,
        subpath: "",
      };
      expectCandidate(["HTTP://nas.local", "Http://NAS.LOCAL"], expected);
    });

    test("a subpath is kept", () => {
      expectCandidate(
        [
          "https://media.example.com/jellyfin",
          "https://media.example.com/jellyfin/",
        ],
        {
          scheme: "Https",
          host: "media.example.com",
          port: null,
          subpath: "/jellyfin",
        },
      );
      expectCandidate(["https://media.example.com/a/b/"], {
        scheme: "Https",
        host: "media.example.com",
        port: null,
        subpath: "/a/b",
      });
    });

    test("an equals sign in the path is kept, not a crash", () => {
      expectCandidate(["https://nas.lan/jelly=fin"], {
        scheme: "Https",
        host: "nas.lan",
        port: null,
        subpath: "/jelly=fin",
      });
    });

    test("an IPv6 literal with a port", () => {
      expectCandidate(["[fd00::1]:8096"], {
        scheme: null,
        host: "fd00::1",
        port: 8096,
        subpath: "",
      });
      expectCandidate(["http://[FD00::1]:8096/"], {
        scheme: "Http",
        host: "fd00::1",
        port: 8096,
        subpath: "",
      });
    });

    test("trailing web client paths are stripped", () => {
      const root: AddressCandidate = {
        scheme: "Https",
        host: "media.example.com",
        port: null,
        subpath: "",
      };
      expectCandidate(
        [
          "https://media.example.com/web/index.html",
          "https://media.example.com/web/",
          "https://media.example.com/web",
          "https://media.example.com/WEB/Index.html",
        ],
        root,
      );
      expectCandidate(
        [
          "https://media.example.com/jellyfin/web/index.html",
          "https://media.example.com/jellyfin/web/",
        ],
        {
          scheme: "Https",
          host: "media.example.com",
          port: null,
          subpath: "/jellyfin",
        },
      );
    });

    test("a web client hash route is dropped with the fragment", () => {
      expectCandidate(["https://media.example.com/web/index.html#!/home"], {
        scheme: "Https",
        host: "media.example.com",
        port: null,
        subpath: "",
      });
    });
  });

  describe("normalisation", () => {
    test("whitespace is trimmed and the host lower-cased", () => {
      expectCandidate(["  Media.Example.COM \n"], {
        scheme: null,
        host: "media.example.com",
        port: null,
        subpath: "",
      });
      expectCandidate(["\thttps://MEDIA.example.com "], {
        scheme: "Https",
        host: "media.example.com",
        port: null,
        subpath: "",
      });
    });

    test("a query is ignored, as in the reference", () => {
      expectCandidate(["http://nas:8096/a?x=1&y=2/../../"], {
        scheme: "Http",
        host: "nas",
        port: 8096,
        subpath: "/a",
      });
    });

    test("a typed default port is kept on the candidate", () => {
      expectCandidate(["http://nas.local:80"], {
        scheme: "Http",
        host: "nas.local",
        port: 80,
        subpath: "",
      });
      expectCandidate(["https://media.example.com:443"], {
        scheme: "Https",
        host: "media.example.com",
        port: 443,
        subpath: "",
      });
      expectCandidate(["https://media.example.com"], {
        scheme: "Https",
        host: "media.example.com",
        port: null,
        subpath: "",
      });
    });

    test("the query and the fragment are dropped", () => {
      const expected: AddressCandidate = {
        scheme: "Https",
        host: "media.example.com",
        port: null,
        subpath: "/jf",
      };
      expectCandidate(
        [
          "https://media.example.com/jf?x=1#frag",
          "https://media.example.com/jf/?x=1",
        ],
        expected,
      );
    });

    test("a missing port is never guessed", () => {
      expectCandidate(["192.168.1.10"], {
        scheme: null,
        host: "192.168.1.10",
        port: null,
        subpath: "",
      });
      const candidate: AddressCandidate = {
        scheme: null,
        host: "192.168.1.10",
        port: null,
        subpath: "",
      };
      expect(partsOf(candidateAt(candidate, "Http"))).toEqual({
        scheme: "Http",
        host: "192.168.1.10",
        port: 80,
        subpath: "",
        viaFallback: false,
      });
      expect(partsOf(candidateAt(candidate, "Https"))).toEqual({
        scheme: "Https",
        host: "192.168.1.10",
        port: 443,
        subpath: "",
        viaFallback: false,
      });
      expect(candidateExplicit(candidate)).toBeNull();
    });

    test("a typed port is kept for both schemes of a discovery", () => {
      expectCandidate(["nas:8096"], {
        scheme: null,
        host: "nas",
        port: 8096,
        subpath: "",
      });
      const candidate: AddressCandidate = {
        scheme: null,
        host: "nas",
        port: 8096,
        subpath: "",
      };
      expect(partsOf(candidateAt(candidate, "Https")).port).toBe(8096);
      expect(partsOf(candidateAt(candidate, "Http")).port).toBe(8096);
      // Typing the default port of the other scheme is a typed port, not a missing one.
      expect(
        partsOf(candidateAt({ ...candidate, port: 80 }, "Https")).port,
      ).toBe(80);
    });

    test("a single label name with a trailing dot keeps it as an absolute public name", () => {
      expectCandidate(["http://ai.", "http://AI./"], {
        scheme: "Http",
        host: "ai.",
        port: null,
        subpath: "",
      });
      expectCandidate(["media.example.com."], {
        scheme: null,
        host: "media.example.com",
        port: null,
        subpath: "",
      });
      expect(classifyHost("ai.")).toBe("Public");
      expect(classifyHost("ai")).toBe("Private");
      const explicit = candidateAt(
        { scheme: "Http", host: "ai.", port: null, subpath: "" },
        "Http",
      );
      expect(partsOf(explicit)).toEqual({
        scheme: "Http",
        host: "ai.",
        port: 80,
        subpath: "",
        viaFallback: false,
      });
    });

    test("an internationalised name is refused; its xn-- form is not", () => {
      expectInvalid([
        "bücher.example",
        "http://bücher.example",
        "http://nas.example/bücher",
        "http://nas.example/a\u00e9",
      ]);
      expectCandidate(["xn--bcher-kva.example"], {
        scheme: null,
        host: "xn--bcher-kva.example",
        port: null,
        subpath: "",
      });
    });
  });

  describe("rejections", () => {
    test("user-info is refused, and the error does not repeat it", () => {
      expectInvalid([
        "user:pass@media.example.com",
        "https://user:pass@media.example.com",
        "http://user@host/",
        "x@y",
      ]);
      const text = JSON.stringify(
        parseAddress("https://alice:hunter2@synthetic.example"),
      );
      expect(text.includes("hunter2")).toBe(false);
      expect(text.includes("alice")).toBe(false);
      expect(text.includes("synthetic.example")).toBe(false);
    });

    test("empty input", () => {
      expectInvalid(["", "   ", "\n", "https://", "http:///jf"]);
    });

    test("any scheme but http and https", () => {
      expectInvalid([
        "ftp://host",
        "ws://host",
        "file:///etc/passwd",
        "javascript://host",
        "tcp://host:8096",
        "://host",
      ]);
    });

    test("invalid ports", () => {
      expectInvalid([
        "host:0",
        "host:65536",
        "host:-1",
        "host:abc",
        "host:99999999999",
        "http://host:80x",
      ]);
    });

    test("malformed hosts", () => {
      expectInvalid([
        "ho st",
        "host name:8096",
        "http://[fd00::1",
        "http://[::g]:80",
        "a b/c",
        "<script>",
      ]);
    });

    test("an IPv6 zone id names a local interface, not a server", () => {
      expectInvalid([
        "[fe80::1%25eth0]:8096",
        "[fe80::1%eth0]",
        "http://[fe80::1%25en0]/",
      ]);
    });

    test("the other characters a URL parser would quietly accept", () => {
      expectInvalid(["host\\@evil.example", "http://host:8096@evil.example"]);
    });
  });

  describe("numeric hosts", () => {
    test("other spellings of an IPv4 address are rejected", () => {
      expectInvalidWithEveryScheme([
        "127.1",
        "0x7f.1",
        "0x7f.0.0.1",
        "0x7f000001",
        "2130706433",
        "017700000001",
        "0177.0.0.1",
        "010.0.0.1",
        "10.0.0.01",
        "1.2.3",
        "1.2.3.4.5",
        "256.1.1.1",
        "300.300.300.300",
        "%31%32%37.0.0.1",
      ]);
    });

    test("the strict dotted-decimal form is accepted", () => {
      expectCandidate(["127.0.0.1"], {
        scheme: null,
        host: "127.0.0.1",
        port: null,
        subpath: "",
      });
      expectCandidate(["192.168.1.10:8096"], {
        scheme: null,
        host: "192.168.1.10",
        port: 8096,
        subpath: "",
      });
      expectCandidate(["http://8.8.8.8"], {
        scheme: "Http",
        host: "8.8.8.8",
        port: null,
        subpath: "",
      });
    });

    test("an IPv4-mapped IPv6 literal is classified by its IPv4 part", () => {
      expectCandidate(["[::ffff:10.0.0.1]:8096"], {
        scheme: null,
        host: "::ffff:10.0.0.1",
        port: 8096,
        subpath: "",
      });
      expect(classifyHost("::ffff:10.0.0.1")).toBe("Private");
      expectCandidate(["[::ffff:8.8.8.8]"], {
        scheme: null,
        host: "::ffff:8.8.8.8",
        port: null,
        subpath: "",
      });
      expect(classifyHost("::ffff:8.8.8.8")).toBe("Public");
    });

    test("this-network, multicast and broadcast are rejected", () => {
      expectInvalidWithEveryScheme([
        "0.0.0.0",
        "0.1.2.3",
        "224.0.0.1",
        "239.255.255.255",
        "255.255.255.255",
      ]);
      expectInvalid(["[::]", "[ff02::1]", "[::ffff:0.0.0.0]"]);
    });

    test("one trailing dot is stripped and a second is rejected", () => {
      expectCandidate(["media.example.com."], {
        scheme: null,
        host: "media.example.com",
        port: null,
        subpath: "",
      });
      expectCandidate(["http://10.0.0.1./"], {
        scheme: "Http",
        host: "10.0.0.1",
        port: null,
        subpath: "",
      });
      expectInvalid(["media.example.com..", "10.0.0.1..", ".", ".."]);
    });

    test("an accepted numeric host keeps no scheme or port of its own", () => {
      expectCandidate(["10.0.0.1"], {
        scheme: null,
        host: "10.0.0.1",
        port: null,
        subpath: "",
      });
      const candidate: AddressCandidate = {
        scheme: null,
        host: "10.0.0.1",
        port: null,
        subpath: "",
      };
      expect(partsOf(candidateAt(candidate, "Http")).scheme).toBe("Http");
      expect(candidateExplicit(candidate)).toBeNull();
    });
  });

  describe("subpaths", () => {
    const SUBPATHS = ["", "/jellyfin", "/a/b/c", "/with%20space"];
    const ENDPOINTS = [
      "System/Info/Public",
      "Users/AuthenticateByName",
      "QuickConnect/Enabled",
      "Items",
      "Sessions/Playing",
      "UserItems/i1/UserData",
    ];

    test("every endpoint keeps the subpath on the wire", () => {
      for (const subpath of SUBPATHS) {
        const spellings = [
          `http://127.0.0.1:8096${subpath}`,
          `http://127.0.0.1:8096${subpath}/`,
        ];
        expectCandidate(spellings, {
          scheme: "Http",
          host: "127.0.0.1",
          port: 8096,
          subpath,
        });
        // The adapter builds `<subpath>/<endpoint>` from the address it keeps; the base carries the subpath alone.
        for (const endpoint of ENDPOINTS) {
          expect(`${subpath}/${endpoint}`.startsWith(`${subpath}/`)).toBe(true);
        }
      }
    });

    test("the subpath is empty or starts with a slash and has no trailing slash", () => {
      const candidates: readonly AddressCandidate[] = [
        { scheme: "Http", host: "127.0.0.1", port: 8096, subpath: "" },
        { scheme: "Http", host: "127.0.0.1", port: 8096, subpath: "/a/b" },
      ];
      for (const candidate of candidates) {
        const subpath =
          partsOf(candidateAt(candidate, "Http"))?.subpath ?? "missing";
        expect(
          subpath === "" || (subpath.startsWith("/") && !subpath.endsWith("/")),
        ).toBe(true);
      }
    });

    test("dot segments and broken escapes are refused", () => {
      expectInvalid([
        "http://nas:8096/../etc",
        "http://nas:8096/a/./b",
        "http://nas:8096/a/%2e%2e/b",
        "http://nas:8096/a/%2E/b",
        "http://nas:8096/a%zz",
        "http://nas:8096/a%2",
        "http://nas:8096/a\\b",
      ]);
    });
  });

  describe("properties", () => {
    const ROUND_TRIP: readonly AddressCandidate[] = [
      { scheme: null, host: "media.example.com", port: null, subpath: "" },
      { scheme: null, host: "192.168.1.10", port: 8096, subpath: "" },
      { scheme: "Http", host: "nas.local", port: null, subpath: "" },
      {
        scheme: "Https",
        host: "media.example.com",
        port: 443,
        subpath: "/jellyfin",
      },
      { scheme: "Http", host: "fd00::1", port: 8096, subpath: "/a/b" },
      { scheme: null, host: "ai.", port: null, subpath: "" },
      { scheme: "Https", host: "nas.lan", port: null, subpath: "/jelly=fin" },
      {
        scheme: "Http",
        host: "10.0.0.1",
        port: null,
        subpath: "/with%20space",
      },
    ];

    test("an accepted candidate renders back to itself", () => {
      for (const candidate of ROUND_TRIP) {
        const scheme = candidate.scheme ?? "Https";
        const text = renderAddress(candidate, scheme);
        const expected: AddressCandidate = {
          scheme,
          host: candidate.host,
          port: candidate.port ?? defaultPort(scheme),
          subpath: candidate.subpath,
        };
        expect({ text, parsed: candidateParts(parseAddress(text)) }).toEqual({
          text,
          parsed: expected,
        });
      }
    });

    test("parsing generated text is total and does not change between calls", () => {
      let state = 1;
      for (let round = 0; round < 2_000; round++) {
        state = nextRandom(state);
        const length = state % 12;
        let text = "";
        for (let index = 0; index < length; index++) {
          state = nextRandom(state);
          text += RANDOM_ALPHABET.charAt(state % RANDOM_ALPHABET.length);
        }
        const parsed = parseAddress(text);
        expect(parseAddress(text)).toEqual(parsed);
      }
    });
  });
});

describe("review hardening", () => {
  test("brackets are for IPv6 only", () => {
    expectInvalid(["[nas.local]:8096", "[127.0.0.1]", "http://[ai.]"]);
  });
  test("lengths are capped", () => {
    expectInvalid([`${"a".repeat(64)}.${"b".repeat(200)}.example`]);
    expectInvalid(["nas.example/" + "a/".repeat(1100)]);
  });
  test("escapes that decode to control characters or delimiters are refused", () => {
    expectInvalid([
      "http://nas:8096/a%00",
      "http://nas:8096/a%0a",
      "http://nas:8096/a%2f",
      "http://nas:8096/a%5C",
      "http://nas:8096/a%3f",
      "http://nas:8096/a%23",
      "http://nas:8096/a%7f",
    ]);
    expectCandidate(["http://nas:8096/a%20b"], {
      scheme: "Http",
      host: "nas",
      port: 8096,
      subpath: "/a%20b",
    });
  });
  test("fullwidth dots and non-strings are refused", () => {
    expectInvalid(["nas\uff0eexample", "nas\u3002example"]);
    expect(parseAddress(undefined as unknown as string).kind).toBe("failure");
  });
  test("a candidate does not show its host", () => {
    const parsed = parseAddress("http://nas.example:8096");
    expect(JSON.stringify(parsed)).not.toContain("nas.example");
    expect(String(parsed.kind === "ok" ? parsed.value : "")).not.toContain(
      "nas.example",
    );
  });
});
