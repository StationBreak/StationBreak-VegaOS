// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { serverId, userId } from "../ids";
import { AccessToken } from "../secrets";
import { serverAddress, serverAddressesEqual } from "../serverAddress";
import { storedSession } from "../session";
import {
  STORED_SESSION_FORMAT_VERSION,
  decodeStoredSession,
  encodeStoredSession,
} from "../storedSessionCodec";

// Synthetic values only.
const TOKEN = "synthetic-token-0001";
const ADDRESS = serverAddress("Https", "media.example", 8920, "/jf");
const STORED = storedSession(
  userId("a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0"),
  new AccessToken(TOKEN),
  serverId("0123456789abcdef0123456789abcdef"),
  ADDRESS,
  null,
);

function record(): Record<string, unknown> {
  return JSON.parse(encodeStoredSession(STORED)) as Record<string, unknown>;
}

describe("storedSessionCodec", () => {
  test("round-trips every field", () => {
    const decoded = decodeStoredSession(encodeStoredSession(STORED));
    expect(decoded).not.toBeNull();
    if (decoded === null) return;
    expect(decoded.userId.value).toBe(STORED.userId.value);
    expect(decoded.serverId.value).toBe(STORED.serverId.value);
    expect(decoded.token.equals(STORED.token)).toBe(true);
    expect(serverAddressesEqual(decoded.address, ADDRESS)).toBe(true);
    expect(decoded.acknowledgement).toBeNull();
  });

  test("writes one versioned record with exactly the fields restore needs", () => {
    const json = record();
    expect(json.version).toBe(STORED_SESSION_FORMAT_VERSION);
    expect(Object.keys(json).sort()).toEqual(
      ["address", "serverId", "token", "userId", "version"].sort(),
    );
    expect(Object.keys(json).some((k) => /device|name|admin/i.test(k))).toBe(
      false,
    );
  });

  test("another version is none", () => {
    expect(
      decodeStoredSession(JSON.stringify({ ...record(), version: 2 })),
    ).toBeNull();
    expect(
      decodeStoredSession(JSON.stringify({ ...record(), version: "1" })),
    ).toBeNull();
  });

  test.each([
    ["not JSON", "{ not json"],
    ["an array", "[]"],
    ["null", "null"],
    ["a string", JSON.stringify("text")],
  ])("%s is none", (_label, text) => {
    expect(decodeStoredSession(text)).toBeNull();
  });

  test.each([
    ["a blank token", { token: " " }],
    ["a token that is not header-safe", { token: 'a"b' }],
    ["a token that is not a string", { token: 7 }],
    ["a blank user ID", { userId: "" }],
    ["a user ID with a slash", { userId: "a/b" }],
    ["a blank server ID", { serverId: "" }],
    ["a missing server ID", { serverId: undefined }],
    ["an address with another scheme", { address: { scheme: "Ftp" } }],
    ["an address that is not an object", { address: "https://x" }],
    [
      "an address with no fallback flag",
      { address: { viaFallback: undefined } },
    ],
    ["an address with a bad port", { address: { port: 70000 } }],
  ])("refuses %s", (_label, change) => {
    const base = record();
    const changed: Record<string, unknown> = { ...base };
    for (const [key, value] of Object.entries(change)) {
      changed[key] =
        key === "address" && typeof value === "object" && value !== null
          ? { ...(base.address as object), ...value }
          : value;
    }
    expect(decodeStoredSession(JSON.stringify(changed))).toBeNull();
  });

  test("refuses to encode a session that carries a cleartext acknowledgement", () => {
    const http = serverAddress("Http", "media.example", 8096);
    const acknowledged = storedSession(
      STORED.userId,
      STORED.token,
      STORED.serverId,
      http,
      { address: http },
    );
    expect(() => encodeStoredSession(acknowledged)).toThrow(
      "A session with a cleartext acknowledgement is never stored",
    );
  });

  test("an error never names the token", () => {
    let message = "";
    try {
      decodeStoredSession(JSON.stringify({ ...record(), userId: "" }));
    } catch (e) {
      message = String(e);
    }
    expect(message).not.toContain(TOKEN);
  });
});
