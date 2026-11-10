// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { inspect } from "util";
import { PlaySessionId, serverId, userId } from "../ids";
import { certificateEvidence, spkiPin, SpkiPin } from "../certificates";
import { AccessToken } from "../secrets";
import {
  acknowledgementMatches,
  cleartextAcknowledgement,
  serverAddress,
  serverAddressesEqual,
} from "../serverAddress";
import {
  compareServerVersion,
  parseServerVersion,
  serverInfo,
  serverVersion,
} from "../serverInfo";
import { session, signInRequest, storedSession } from "../session";

/** `password.toCharArray()`, so the test hands over the same `Uint8Array` the app does. */
function charArray(text: string): Uint8Array {
  const out = new Uint8Array(text.length);
  for (let index = 0; index < text.length; index++) {
    out[index] = text.charCodeAt(index);
  }
  return out;
}

describe("ServerAddressTest", () => {
  test("idsAreNeverBlank", () => {
    expect(serverId("abc").value).toBe("abc");
    expect(userId("u1").value).toBe("u1");
    expect(() => serverId(" ")).toThrow();
    expect(() => userId("")).toThrow();
    expect(serverId("abc")).not.toEqual(userId("abc"));
  });

  test("parsesAServerVersionAndOrdersIt", () => {
    expect(parseServerVersion("12.2.1")).toEqual(serverVersion(12, 2, 1));
    expect(parseServerVersion("12.0")).toEqual(serverVersion(12, 0, 0));
    expect(parseServerVersion("10.11.0-rc.1")).toEqual(
      serverVersion(10, 11, 0),
    );
    expect(parseServerVersion("12.0.0.0")).toEqual(serverVersion(12, 0, 0));
    expect(parseServerVersion("")).toBeNull();
    expect(parseServerVersion("twelve")).toBeNull();
    expect(parseServerVersion("-1.0.0")).toBeNull();
    expect(
      compareServerVersion(serverVersion(12, 0, 0), serverVersion(12, 0, 1)),
    ).toBeLessThan(0);
    expect(
      compareServerVersion(serverVersion(11, 99, 99), serverVersion(12, 0, 0)),
    ).toBeLessThan(0);
    expect(
      compareServerVersion(serverVersion(13, 0, 0), serverVersion(12, 2, 9)),
    ).toBeGreaterThan(0);
    expect(serverVersion(12, 2, 1).toString()).toBe("12.2.1");
  });

  test("serverInfoCarriesNameIdAndVersion", () => {
    const info = serverInfo("Home", serverId("abc"), serverVersion(12, 2, 0));
    expect(info.name).toBe("Home");
    expect(info.id).toEqual(serverId("abc"));
    expect(info.version).toEqual(serverVersion(12, 2, 0));
  });
});

describe("SecretTypesTest", () => {
  const token = "fake-token-for-tests-0123456789";
  const password = "fake-password-for-tests";
  const address = serverAddress("Https", "jellyfin.example", 443);
  const server = serverInfo("Home", serverId("srv1"), serverVersion(12, 2, 0));

  test("sessionToStringHasNoTokenAndNoHost", () => {
    const signedIn = session(
      userId("user1"),
      new AccessToken(token),
      server,
      address,
      null,
      true,
    );
    const text = signedIn.toString();
    expect(text).not.toContain(token);
    expect(text).not.toContain("jellyfin.example");
    expect(text).toContain("***");
  });

  test("storedSessionToStringHasNoTokenAndNoHost", () => {
    const stored = storedSession(
      userId("user1"),
      new AccessToken(token),
      server.id,
      address,
      null,
    );
    const text = stored.toString();
    expect(text).not.toContain(token);
    expect(text).not.toContain("jellyfin.example");
  });

  test("aSessionCarriesTheAddressAndAcknowledgementItWasIssuedFor", () => {
    const http = serverAddress("Http", "jellyfin.example", 8096, "", true);
    const acknowledgement = cleartextAcknowledgement(http);
    const signedIn = session(
      userId("user1"),
      new AccessToken(token),
      server,
      http,
      acknowledgement,
      false,
    );
    // Concealed values have no enumerable fields, so toEqual would call any two of them equal: compare for real.
    expect(serverAddressesEqual(signedIn.address, http)).toBe(true);
    expect(signedIn.acknowledgement).not.toBeNull();
    expect(
      serverAddressesEqual(
        (signedIn.acknowledgement as typeof acknowledgement).address,
        acknowledgement.address,
      ),
    ).toBe(true);
    expect(serverAddressesEqual(signedIn.toStored().address, http)).toBe(true);
    expect(
      acknowledgementMatches(
        signedIn.toStored().acknowledgement as typeof acknowledgement,
        http,
      ),
    ).toBe(true);
    expect(signedIn.toStored().serverId).toEqual(server.id);
  });

  test("signInRequestToStringHasNeitherPasswordNorHost", () => {
    const request = signInRequest(address, "alice", charArray(password), null);
    const text = request.toString();
    expect(text).not.toContain(password);
    expect(text).not.toContain("jellyfin.example");
    expect(text).not.toContain("alice");
  });
});

// The guardian's findings: a session, a stored session and a sign-in request keep their fields out of console and
// inspect output, and a user ID or server ID cannot carry path characters.

describe("concealed credentials", () => {
  test("a sign-in request does not show its username, password or host to json or inspect", () => {
    const request = signInRequest(
      serverAddress("Https", "nas.private-example.test", 443),
      "private-user-name",
      new TextEncoder().encode("private-password-value"),
      null,
    );
    const shown = [
      JSON.stringify(request),
      inspect(request, { depth: 6 }),
      String(request),
      JSON.stringify({ ...request }),
    ];
    const leaks = shown.filter((t) =>
      /private-example|private-user-name|private-password|112,114/.test(t),
    );
    expect(leaks).toEqual([]);
  });

  test("a user id or server id with a path character is refused", () => {
    const bad = ["a/b", "a..b/c", "a?b", "a#b", "a b", "a%2fb", "../x"];
    const failures: string[] = [];
    for (const text of bad) {
      for (const make of [() => userId(text), () => serverId(text)]) {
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
});

describe("more concealed values", () => {
  test("a play session id and a tls pin keep their content out of inspect, spread and entries", () => {
    const play = new PlaySessionId("abcdef0123456789abcdef0123456789");
    const pin = spkiPin(new Uint8Array(SpkiPin.SIZE).fill(0xab));
    const shown = [
      inspect(play, { depth: 5 }),
      JSON.stringify({ ...play }),
      JSON.stringify(Object.entries(play)),
      inspect(pin, { depth: 5 }),
      JSON.stringify({ ...pin }),
      JSON.stringify(Object.entries(pin)),
      JSON.stringify(Object.keys(certificateEvidence(pin, true, 1n, 2n))),
    ];
    const leaks = shown.filter((t) => /abcdef0123|171,171|ABAB/i.test(t));
    expect(leaks).toEqual([]);
    expect(play.value).toBe("abcdef0123456789abcdef0123456789");
  });

  test("a subpath with a percent-encoded dot segment is refused", () => {
    const bad = ["/%2e%2e/x", "/%2E%2E", "/.%2e", "/%2e./x", "/a/%2e/b"];
    const failures: string[] = [];
    for (const subpath of bad) {
      try {
        serverAddress("Https", "media.example.com", 443, subpath);
        failures.push(subpath);
      } catch {
        // refused
      }
    }
    expect(failures).toEqual([]);
  });
});
