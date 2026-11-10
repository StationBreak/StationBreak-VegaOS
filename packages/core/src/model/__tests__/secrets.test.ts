// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { AccessToken, QuickConnectSecret } from "../secrets";
import { bindsTo, serverAddress } from "../serverAddress";

describe("AccessToken", () => {
  const raw = "fake-token-for-tests-0123456789";

  test("to string is redacted", () => {
    expect(new AccessToken(raw).toString()).toBe("AccessToken(***)");
  });

  test("to json is redacted", () => {
    expect(JSON.stringify(new AccessToken(raw))).toBe('"AccessToken(***)"');
  });

  test("the raw value is reachable through the accessor", () => {
    expect(new AccessToken(raw).reveal()).toBe(raw);
  });

  test("compares by value", () => {
    expect(new AccessToken(raw).equals(new AccessToken(raw))).toBe(true);
    expect(new AccessToken(raw).hashCode()).toBe(
      new AccessToken(raw).hashCode(),
    );
    expect(
      new AccessToken(raw).equals(new AccessToken("another-fake-token")),
    ).toBe(false);
  });

  test("never blank", () => {
    expect(() => new AccessToken(" ")).toThrow();
  });

  test("the quick connect secret is redacted too", () => {
    const secret = new QuickConnectSecret("fake-quick-connect-secret");
    expect(secret.toString()).toBe("QuickConnectSecret(***)");
    expect(secret.reveal()).toBe("fake-quick-connect-secret");
  });
});

// The Session, StoredSession and SignInRequest cases of the Kotlin `SessionTypesTest` need those types, which are not
// part of this translation; the address cases below are the ones these types carry.
describe("ServerAddress", () => {
  test("an address binds to its own host port and subpath and to its https upgrade", () => {
    const http = serverAddress("Http", "jellyfin.example", 8096, "/jf");
    expect(bindsTo(http, http)).toBe(true);
    expect(
      bindsTo(serverAddress("Https", "jellyfin.example", 443, "/jf"), http),
    ).toBe(true);
    expect(
      bindsTo(serverAddress("Https", "jellyfin.example", 8096, "/jf"), http),
    ).toBe(true);
    expect(
      bindsTo(serverAddress("Https", "other.example", 443, "/jf"), http),
    ).toBe(false);
    expect(
      bindsTo(serverAddress("Https", "jellyfin.example", 9443, "/jf"), http),
    ).toBe(false);
    expect(
      bindsTo(serverAddress("Https", "jellyfin.example", 443, "/other"), http),
    ).toBe(false);
    // Never a downgrade.
    expect(
      bindsTo(http, serverAddress("Https", "jellyfin.example", 443, "/jf")),
    ).toBe(false);
  });
});

describe("credentials are header-safe", () => {
  test("a token or secret holding a quote, comma, backslash, space or control character is refused", () => {
    const bad = [
      'ab"cd',
      "ab,cd",
      "ab\\cd",
      "ab cd",
      "ab\ncd",
      "ab\rcd",
      "ab\u0000cd",
      "ab\u007fcd",
      "ab\u00e9cd",
    ];
    const failures: string[] = [];
    for (const text of bad) {
      for (const make of [
        () => new AccessToken(text),
        () => new QuickConnectSecret(text),
      ]) {
        try {
          make();
          failures.push(JSON.stringify(text));
        } catch {
          // refused
        }
      }
    }
    expect(failures).toEqual([]);
  });

  test("a normal token still works and compares by value", () => {
    expect(
      new AccessToken("0123456789abcdef0123456789abcdef").equals(
        new AccessToken("0123456789abcdef0123456789abcdef"),
      ),
    ).toBe(true);
    expect(new AccessToken("aaaa").equals(new AccessToken("aaab"))).toBe(false);
    expect(new AccessToken("aaaa").equals(new AccessToken("aaaaa"))).toBe(
      false,
    );
  });
});
