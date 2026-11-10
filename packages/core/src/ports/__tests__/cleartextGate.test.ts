// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  checkCleartext,
  CleartextNotConfirmed,
} from "../../model/cleartextGate";
import {
  cleartextAcknowledgement,
  copyServerAddress,
  serverAddress,
  type CleartextAcknowledgement,
} from "../../model/serverAddress";

/** Angua (Security) R7: an acknowledgement is bound to one address, and the port accepts it only in that form. */
describe("cleartext gate", () => {
  const publicHttp = serverAddress("Http", "media.example.com", 8096, "/jf");

  test("cleartext to a public host needs an acknowledgement", () => {
    expect(checkCleartext(publicHttp, null)).toBeInstanceOf(
      CleartextNotConfirmed,
    );
  });

  test("the matching acknowledgement passes", () => {
    expect(
      checkCleartext(publicHttp, cleartextAcknowledgement(publicHttp)),
    ).toBeNull();
  });

  test("an acknowledgement for another host, port, scheme or subpath fails", () => {
    const others = [
      copyServerAddress(publicHttp, { host: "other.example.com" }),
      copyServerAddress(publicHttp, { port: 8097 }),
      copyServerAddress(publicHttp, { scheme: "Https" }),
      copyServerAddress(publicHttp, { subpath: "/jf2" }),
    ];

    const failures: string[] = [];
    for (const other of others) {
      const result = checkCleartext(
        publicHttp,
        cleartextAcknowledgement(other),
      );
      if (!(result instanceof CleartextNotConfirmed)) {
        failures.push(
          `${other.scheme}:${other.port}:${other.host}:${other.subpath}`,
        );
      }
    }
    expect(failures).toEqual([]);
  });

  test("private and https addresses need none", () => {
    expect(
      checkCleartext(serverAddress("Http", "192.168.1.10", 8096), null),
    ).toBeNull();
    expect(
      checkCleartext(serverAddress("Http", "nas.local", 80), null),
    ).toBeNull();
    expect(
      checkCleartext(serverAddress("Https", "media.example.com", 443), null),
    ).toBeNull();
  });

  test("http reached by fallback needs the acknowledgement even on the LAN", () => {
    const fallback = serverAddress("Http", "192.168.1.10", 8096, "", true);

    expect(checkCleartext(fallback, null)).toBeInstanceOf(
      CleartextNotConfirmed,
    );

    const typedAck = cleartextAcknowledgement(
      serverAddress("Http", "192.168.1.10", 8096, "", false),
    );
    expect(checkCleartext(fallback, typedAck)).toBeInstanceOf(
      CleartextNotConfirmed,
    );

    expect(
      checkCleartext(fallback, cleartextAcknowledgement(fallback)),
    ).toBeNull();
  });

  test("http typed for a private host needs none", () => {
    expect(
      checkCleartext(serverAddress("Http", "192.168.1.10", 8096), null),
    ).toBeNull();
    expect(
      checkCleartext(serverAddress("Http", "jellyfin", 8096), null),
    ).toBeNull();
  });

  test("an unneeded acknowledgement is harmless", () => {
    const privateAddress = serverAddress("Http", "192.168.1.10", 8096);
    expect(
      checkCleartext(privateAddress, cleartextAcknowledgement(publicHttp)),
    ).toBeNull();
  });

  test("no port method takes an acknowledgement as a flag or a string", () => {
    // TypeScript erases an interface's parameter types at runtime, so the honest check left is that the gate rejects
    // every acknowledgement that is not the CleartextAcknowledgement shape.
    const flag = true as unknown as CleartextAcknowledgement;
    const text = "confirmed" as unknown as CleartextAcknowledgement;

    expect(checkCleartext(publicHttp, flag)).toBeInstanceOf(
      CleartextNotConfirmed,
    );
    expect(checkCleartext(publicHttp, text)).toBeInstanceOf(
      CleartextNotConfirmed,
    );
  });

  test("anything that is not an acknowledgement-shaped object fails closed, never throws", () => {
    const bad: unknown[] = [
      undefined,
      null,
      true,
      false,
      0,
      "confirmed",
      {},
      { address: null },
      { address: "https://x" },
      [],
    ];
    const failures: string[] = [];
    for (const value of bad) {
      let result: unknown;
      try {
        result = checkCleartext(publicHttp, value as CleartextAcknowledgement);
      } catch (e) {
        failures.push(`${String(value)}: threw ${String(e)}`);
        continue;
      }
      if (!(result instanceof CleartextNotConfirmed))
        failures.push(`${String(value)}: let cleartext through`);
    }
    expect(failures).toEqual([]);
  });
});
