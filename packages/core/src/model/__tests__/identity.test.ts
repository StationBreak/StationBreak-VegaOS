// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { serverId, userId } from "../ids";
import { AccessToken } from "../secrets";
import { cleartextAcknowledgement, serverAddress } from "../serverAddress";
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
    expect(signedIn.address).toEqual(http);
    expect(signedIn.acknowledgement).toEqual(acknowledgement);
    expect(signedIn.toStored().address).toEqual(http);
    expect(signedIn.toStored().acknowledgement).toEqual(acknowledgement);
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
