// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { defaultPort, type Scheme } from "../scheme";
import {
  acknowledgementMatches,
  checkServerAddress,
  cleartextAcknowledgement,
  cleartextAcknowledgementToString,
  cleartextNeedsConfirmation,
  copyServerAddress,
  decodeStoredAddress,
  encodeStoredAddress,
  serverAddress,
  serverAddressesEqual,
  serverAddressBaseUrl,
  serverAddressDisplayText,
  serverAddressToString,
  type ServerAddress,
} from "../serverAddress";

function address(
  scheme: Scheme = "Https",
  host = "media.example.com",
  port: number = defaultPort(scheme),
  subpath = "",
  viaFallback = false,
): ServerAddress {
  return serverAddress(scheme, host, port, subpath, viaFallback);
}

/** True when `action` throws, as a Kotlin `assertFailsWith` expects. */
function refused(action: () => void): boolean {
  try {
    action();
    return false;
  } catch {
    // The throw is what the test wants.
    return true;
  }
}

test("keeps its parts", () => {
  const kept = address("Http", "192.168.1.10", 8096, "/jellyfin");
  expect(kept.scheme).toBe("Http");
  expect(kept.host).toBe("192.168.1.10");
  expect(kept.port).toBe(8096);
  expect(kept.subpath).toBe("/jellyfin");
});

// Defence in depth for the stored record, whose text is `key=value` lines (#232 L7, #234 L6): a subpath of
// "/x\npin=<hex>" would inject a pin, and none of these can come from a real URL.
test("a subpath with a control character is refused", () => {
  const bad = [
    "/a\nb",
    "/a\rb",
    "/a\u0000b",
    "/a\tb",
    "/a\u007fb",
    "/a\u0085b",
    "/x\npin=00",
  ];
  const failures: string[] = [];
  for (const subpath of bad) {
    if (!refused(() => address(undefined, undefined, undefined, subpath))) {
      failures.push(`accepted subpath ${JSON.stringify(subpath)}`);
    }
  }
  expect(failures).toEqual([]);
});

test("a host with a control character or an equals sign is refused", () => {
  const bad = [
    "nas\nhost",
    "nas\rhost",
    "nas\u0000",
    "nas\thost",
    "nas=host",
    "=",
    "nas\u007f",
  ];
  const failures: string[] = [];
  for (const host of bad) {
    if (!refused(() => address(undefined, host))) {
      failures.push(`accepted host ${JSON.stringify(host)}`);
    }
  }
  expect(failures).toEqual([]);
});

// OkHttp leaves '=' unencoded in a path, so a real URL like https://nas.lan/jelly=fin reaches here. The stored
// record splits a line on its first '=', so one in a value is harmless.
test("an equals sign in a subpath is accepted", () => {
  expect(address(undefined, undefined, undefined, "/a=b").subpath).toBe("/a=b");
  expect(address(undefined, undefined, undefined, "/=").subpath).toBe("/=");
});

test("an ordinary percent encoded subpath still passes", () => {
  expect(
    address(undefined, undefined, undefined, "/media%20server/jelly-fin_1.0~x")
      .subpath,
  ).toBe("/media%20server/jelly-fin_1.0~x");
});

test("default ports come from the scheme", () => {
  expect(defaultPort("Http")).toBe(80);
  expect(defaultPort("Https")).toBe(443);
});

test("base url omits a default port and keeps the subpath", () => {
  expect(serverAddressBaseUrl(address())).toBe("https://media.example.com");
  expect(serverAddressBaseUrl(address("Http", "nas"))).toBe("http://nas");
  expect(serverAddressBaseUrl(address("Http", "192.168.1.10", 8096))).toBe(
    "http://192.168.1.10:8096",
  );
  expect(
    serverAddressBaseUrl(address("Https", "media.example.com", 8920, "/jf")),
  ).toBe("https://media.example.com:8920/jf");
  // A non-default port for the other scheme is not a default.
  expect(serverAddressBaseUrl(address("Https", "media.example.com", 80))).toBe(
    "https://media.example.com:80",
  );
});

test("base url brackets an ipv6 literal", () => {
  expect(serverAddressBaseUrl(address("Http", "fd00::1", 8096))).toBe(
    "http://[fd00::1]:8096",
  );
});

test("display text drops http:// only for a fallback address", () => {
  expect(serverAddressDisplayText(address("Http", "nas", 8096, "", true))).toBe(
    "nas:8096",
  );
  expect(serverAddressDisplayText(address("Http", "nas", 8096))).toBe(
    "http://nas:8096",
  );
  expect(serverAddressDisplayText(address())).toBe("https://media.example.com");
});

test("cleartext needs confirmation only for http to a non private host", () => {
  expect(cleartextNeedsConfirmation(address("Http", "media.example.com"))).toBe(
    true,
  );
  expect(cleartextNeedsConfirmation(address("Http", "100.64.0.1"))).toBe(true);
  expect(cleartextNeedsConfirmation(address("Http", "8.8.8.8", 8096))).toBe(
    true,
  );
  expect(
    cleartextNeedsConfirmation(address("Http", "192.168.1.10", 8096)),
  ).toBe(false);
  expect(cleartextNeedsConfirmation(address("Http", "nas.local"))).toBe(false);
  expect(cleartextNeedsConfirmation(address("Http", "fd00::1", 8096))).toBe(
    false,
  );
  expect(
    cleartextNeedsConfirmation(address("Https", "media.example.com")),
  ).toBe(false);
  expect(cleartextNeedsConfirmation(address("Https", "8.8.8.8"))).toBe(false);
});

test("to string redacts the host and the subpath", () => {
  const text = serverAddressToString(
    address("Https", "media.example.com", 8920, "/secret-path"),
  );
  expect(text.includes("media.example.com")).toBe(false);
  expect(text.includes("secret-path")).toBe(false);
  expect(text.includes("8920")).toBe(true);
  const ipText = serverAddressToString(address("Http", "192.168.1.10", 8096));
  expect(ipText.includes("192.168.1.10")).toBe(false);
});

test("equality ignores nothing", () => {
  const base = address("Http", "192.168.1.10", 8096, "/jf");
  expect(
    serverAddressesEqual(address("Http", "192.168.1.10", 8096, "/jf"), base),
  ).toBe(true);
  expect(
    serverAddressesEqual(copyServerAddress(base, { scheme: "Https" }), base),
  ).toBe(false);
  expect(
    serverAddressesEqual(
      copyServerAddress(base, { host: "192.168.1.11" }),
      base,
    ),
  ).toBe(false);
  expect(
    serverAddressesEqual(copyServerAddress(base, { port: 8097 }), base),
  ).toBe(false);
  expect(
    serverAddressesEqual(copyServerAddress(base, { subpath: "" }), base),
  ).toBe(false);
  expect(
    serverAddressesEqual(copyServerAddress(base, { subpath: "/jf2" }), base),
  ).toBe(false);
});

test("rejects an invalid port or subpath", () => {
  expect(() => address(undefined, undefined, 0)).toThrow();
  expect(() => address(undefined, undefined, 65536)).toThrow();
  expect(() => address(undefined, undefined, undefined, "jellyfin")).toThrow();
  expect(() =>
    address(undefined, undefined, undefined, "/jellyfin/"),
  ).toThrow();
  expect(() => address(undefined, "")).toThrow();
});

test("rejects a host the classifier calls invalid or not lower case", () => {
  // An address not built by the parser (restored from storage, or a fake) is held to the same rules.
  const bad = [
    "0.0.0.0",
    "127.1",
    "2130706433",
    "224.0.0.1",
    "255.255.255.255",
    "::",
    "ff02::1",
    "a b",
  ];
  const failures: string[] = [];
  for (const host of bad) {
    if (!refused(() => address(undefined, host))) {
      failures.push(`accepted host ${JSON.stringify(host)}`);
    }
  }
  expect(failures).toEqual([]);
  expect(() => address(undefined, "Media.Example.com")).toThrow();
  expect(() => address("Http", "FD00::1")).toThrow();
});

test("the error of an invalid host repeats no host", () => {
  let message = "";
  try {
    address(undefined, "0x7f.1");
  } catch (error) {
    message = error instanceof Error ? error.message : String(error);
  }
  expect(message.length > 0).toBe(true);
  expect(message.includes("0x7f")).toBe(false);
});

test("http reached by fallback always needs confirmation even for a private host", () => {
  // Owner decision (ADR-0014): http chosen after https failed is confirmed once, even on the LAN.
  const typed = address("Http", "192.168.1.10", 8096);
  const fallback = copyServerAddress(typed, { viaFallback: true });
  expect(cleartextNeedsConfirmation(typed)).toBe(false);
  expect(cleartextNeedsConfirmation(fallback)).toBe(true);
  expect(
    cleartextNeedsConfirmation(address("Http", "nas.local", 80, "", true)),
  ).toBe(true);
  expect(cleartextNeedsConfirmation(address("Http", "nas", 80, "", true))).toBe(
    true,
  );
  expect(
    cleartextNeedsConfirmation(
      address("Https", "media.example.com", 443, "", true),
    ),
  ).toBe(false);
  expect(serverAddressesEqual(fallback, typed)).toBe(false);
  expect(
    acknowledgementMatches(cleartextAcknowledgement(typed), fallback),
  ).toBe(false);
  expect(
    acknowledgementMatches(
      cleartextAcknowledgement(fallback),
      copyServerAddress(fallback, {}),
    ),
  ).toBe(true);
});

test("the fallback flag survives json and a record without it is refused", () => {
  const fallback = address("Http", "192.168.1.10", 8096, "", true);
  const json = JSON.stringify(encodeStoredAddress(fallback));
  expect(
    serverAddressesEqual(decodeStoredAddress(JSON.parse(json)), fallback),
  ).toBe(true);
  // A stored record must say whether the address was reached by fallback: a missing flag is refused, not read as false.
  const old = '{"scheme":"Http","host":"nas","port":80}';
  expect(() => decodeStoredAddress(JSON.parse(old))).toThrow();
});

test("round trips through json", () => {
  const original = address("Http", "192.168.1.10", 8096, "/jf");
  const json = JSON.stringify(encodeStoredAddress(original));
  expect(
    serverAddressesEqual(decodeStoredAddress(JSON.parse(json)), original),
  ).toBe(true);
});

test("an invalid stored value fails to decode", () => {
  const json = '{"scheme":"Https","host":"h","port":0,"subpath":""}';
  expect(() => decodeStoredAddress(JSON.parse(json))).toThrow();
});

// The cleartext acknowledgement is bound to exactly one address.

test("an acknowledgement matches only its own address", () => {
  const own = address("Http", "media.example.com", 8096, "/jf");
  const acknowledgement = cleartextAcknowledgement(own);

  expect(
    acknowledgementMatches(acknowledgement, copyServerAddress(own, {})),
  ).toBe(true);
  expect(
    acknowledgementMatches(
      acknowledgement,
      copyServerAddress(own, { host: "other.example.com" }),
    ),
  ).toBe(false);
  expect(
    acknowledgementMatches(
      acknowledgement,
      copyServerAddress(own, { port: 8097 }),
    ),
  ).toBe(false);
  expect(
    acknowledgementMatches(
      acknowledgement,
      copyServerAddress(own, { scheme: "Https" }),
    ),
  ).toBe(false);
  expect(
    acknowledgementMatches(
      acknowledgement,
      copyServerAddress(own, { subpath: "" }),
    ),
  ).toBe(false);
});

test("an acknowledgement does not reveal the host", () => {
  const text = cleartextAcknowledgementToString(
    cleartextAcknowledgement(address("Http", "media.example.com")),
  );
  expect(text.includes("media.example.com")).toBe(false);
});

// The guardian's findings: an address must not show its host to JSON, console or inspect, and a restored address is
// held to the same shape rules as a typed one.

import { inspect } from "util";

test("an address and its acknowledgement keep the host out of json, inspect and spread", () => {
  const secret = address(
    "Http",
    "nas.private-example.test",
    8096,
    "/hidden-path",
    true,
  );
  const ack = cleartextAcknowledgement(secret);
  const shown: string[] = [
    JSON.stringify(secret),
    JSON.stringify(ack),
    JSON.stringify({ nested: secret, list: [ack] }),
    inspect(secret, { depth: 6 }),
    inspect(ack, { depth: 6 }),
    String(secret),
    `${JSON.stringify({ ...secret })}`,
    JSON.stringify(Object.entries(secret)),
  ];
  const leaks = shown.filter(
    (text) => text.includes("private-example") || text.includes("hidden-path"),
  );
  expect(leaks).toEqual([]);
  // The fields are still readable by name, and the explicit encoder is the one way to read them out for storage.
  expect(secret.host).toBe("nas.private-example.test");
  expect(encodeStoredAddress(secret).host).toBe("nas.private-example.test");
});

test("a restored address with a wrong scheme spelling, fallback flag or port is refused", () => {
  const bad: Record<string, unknown>[] = [
    { scheme: "http", host: "nas", port: 80, subpath: "", viaFallback: false },
    { scheme: "HTTP", host: "nas", port: 80, subpath: "", viaFallback: false },
    { scheme: "Ftp", host: "nas", port: 80, subpath: "", viaFallback: false },
    {
      scheme: "Http",
      host: "nas",
      port: 8096.5,
      subpath: "",
      viaFallback: false,
    },
    {
      scheme: "Http",
      host: "nas",
      port: "8096",
      subpath: "",
      viaFallback: false,
    },
  ];
  const failures: string[] = [];
  for (const record of bad) {
    try {
      decodeStoredAddress(record);
      failures.push(JSON.stringify(record));
    } catch {
      // refused, as wanted
    }
  }
  // checkServerAddress itself, called on a hand-built object, refuses the same shapes (the cleartext gate relies on it).
  const forged = {
    scheme: "http",
    host: "nas",
    port: 80,
    subpath: "",
    viaFallback: undefined,
  } as unknown as ReturnType<typeof address>;
  expect(() => checkServerAddress(forged)).toThrow();
  expect(failures).toEqual([]);
});

test("a subpath may not carry a query, fragment, backslash, line separator or dot segment", () => {
  const bad = [
    "/a?b=1",
    "/a#frag",
    "/a\\b",
    "/a\u2028b",
    "/a\u2029b",
    "/a/../b",
    "/./a",
    "/..",
  ];
  const failures: string[] = [];
  for (const subpath of bad) {
    try {
      address("Https", "media.example.com", 443, subpath);
      failures.push(JSON.stringify(subpath));
    } catch {
      // refused
    }
  }
  expect(failures).toEqual([]);
});

// The stored address is plain configuration (decision, #273): it can hold no credential. A host may not carry userinfo
// (`user:pass@host`), and a subpath may not carry a query or fragment (`?api_key=...`), so neither can smuggle a secret in.
test("a host may not carry userinfo, so no credential can ride in an address", () => {
  const bad = [
    "user:pass@a.example",
    "user@a.example",
    ":pass@a.example",
    "a.example@b.example",
    "user:pass@10.0.0.5",
    "user:pass@[::1]",
  ];
  const failures: string[] = [];
  for (const host of bad) {
    try {
      address("Https", host, 443);
      failures.push(host);
    } catch {
      // refused
    }
  }
  expect(failures).toEqual([]);
});

test("a subpath may not carry a token in a query or fragment", () => {
  const bad = [
    "/jf?api_key=abc",
    "/jf?ApiKey=abc",
    "/jf#api_key=abc",
    "/jf/?api_key=abc",
    "?api_key=abc",
    "#t",
  ];
  const failures: string[] = [];
  for (const subpath of bad) {
    try {
      address("Https", "media.example.com", 443, subpath);
      failures.push(subpath);
    } catch {
      // refused
    }
  }
  expect(failures).toEqual([]);
});
