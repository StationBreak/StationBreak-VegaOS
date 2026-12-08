// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  EMPTY_RECORD,
  decodeRecord,
  encodeRecord,
  stateOf,
  UNREADABLE_STATE,
  type KidsLockRecord,
} from "../kidsLockRecord";
import { toBase64, type PinHash } from "../pinHash";
import { SESSION_A } from "../../../testing/kidsLockFakes";

// MUSTs 3 and 4: the decoder reads back exactly what the encoder wrote and refuses everything else.

const pin: PinHash = {
  alg: "sha256",
  salt: new Uint8Array(16).fill(7),
  hash: new Uint8Array(20).fill(9),
  iterations: 10_000,
};
const armed: KidsLockRecord = {
  ...EMPTY_RECORD,
  enabled: true,
  cap: "family",
  pin,
};
const locked: KidsLockRecord = {
  ...armed,
  failures: 5,
  lockedAtMs: 1_700_000_000_000,
  lockedUntilMs: 1_700_000_030_000,
  lockedAtElapsedMs: 5_000,
  lockedSession: SESSION_A,
};
const good = (): Record<string, unknown> =>
  JSON.parse(encodeRecord(locked)) as Record<string, unknown>;
const text = (o: unknown): string => JSON.stringify(o);

describe("the record codec", () => {
  it("round-trips the empty, the armed and the locked-out record", () => {
    for (const r of [
      EMPTY_RECORD,
      armed,
      locked,
      { ...armed, enabled: false },
      { ...EMPTY_RECORD, cap: "teen" as const },
    ]) {
      expect(decodeRecord(encodeRecord(r))).toEqual(r);
    }
  });
  it("round-trips both digests", () => {
    for (const alg of ["sha1", "sha256"] as const) {
      expect(
        decodeRecord(encodeRecord({ ...armed, pin: { ...pin, alg } }))?.pin
          ?.alg,
      ).toBe(alg);
    }
  });
  it("encodes with a fixed key order and no PIN text", () => {
    expect(Object.keys(good())).toEqual([
      "v",
      "enabled",
      "cap",
      "pin",
      "failures",
      "lockedAtMs",
      "lockedUntilMs",
      "lockedAtElapsedMs",
      "lockedSession",
    ]);
  });
  it("refuses to encode a record it would not read back", () => {
    expect(() => encodeRecord({ ...EMPTY_RECORD, enabled: true })).toThrow();
    expect(() => encodeRecord({ ...armed, failures: -1 })).toThrow();
    expect(() =>
      encodeRecord({ ...armed, pin: { ...pin, iterations: 5 } }),
    ).toThrow();
  });
  it("shows the state field by field, never the PIN", () => {
    expect(stateOf(armed)).toEqual({
      enabled: true,
      cap: "family",
      pinSet: true,
    });
    expect(Object.keys(stateOf(armed)).sort()).toEqual([
      "cap",
      "enabled",
      "pinSet",
    ]);
    expect(UNREADABLE_STATE).toEqual({
      enabled: true,
      cap: "kids",
      pinSet: false,
    });
  });
});

describe("a record that is not exactly one the lock wrote is unreadable (MUST 3)", () => {
  const bad = (
    label: string,
    change: (o: Record<string, unknown>) => void,
  ): void => {
    it(label, () => {
      const o = good();
      change(o);
      expect(decodeRecord(text(o))).toBeNull();
    });
  };
  it("accepts the unchanged record (the fuzz starts from a good one)", () => {
    expect(decodeRecord(text(good()))).toEqual(locked);
  });
  for (const field of [
    "failures",
    "lockedAtMs",
    "lockedUntilMs",
    "lockedAtElapsedMs",
  ]) {
    for (const value of [
      "5",
      1.5,
      -1,
      null,
      true,
      [],
      {},
      Number.MAX_SAFE_INTEGER + 2,
    ]) {
      bad(`${field} = ${JSON.stringify(value)}`, (o) => (o[field] = value));
    }
  }
  for (const value of [1, "true", null, 0, "", undefined])
    bad(`enabled = ${String(value)}`, (o) => (o.enabled = value));
  for (const value of [
    "KIDS",
    "Kids",
    "",
    "__proto__",
    "constructor",
    "toString",
    0,
    null,
    ["kids"],
    "adult",
  ]) {
    bad(`cap = ${JSON.stringify(value)}`, (o) => (o.cap = value));
  }
  for (const value of [0, 2, "1", null, undefined])
    bad(`v = ${String(value)}`, (o) => (o.v = value));
  bad("a missing key", (o) => delete o.failures);
  bad("a missing version", (o) => delete o.v);
  bad("an extra key", (o) => (o.extra = 1));
  bad("an inherited-looking key", (o) => (o["__proto__x"] = {}));
  bad(
    "a salt of 15 bytes",
    (o) =>
      ((o.pin as Record<string, unknown>).salt = toBase64(new Uint8Array(15))),
  );
  bad(
    "a salt of 17 bytes",
    (o) =>
      ((o.pin as Record<string, unknown>).salt = toBase64(new Uint8Array(17))),
  );
  bad(
    "a hash of 19 bytes",
    (o) =>
      ((o.pin as Record<string, unknown>).hash = toBase64(new Uint8Array(19))),
  );
  bad(
    "a hash of 21 bytes",
    (o) =>
      ((o.pin as Record<string, unknown>).hash = toBase64(new Uint8Array(21))),
  );
  bad(
    "a salt that is not base64",
    (o) => ((o.pin as Record<string, unknown>).salt = "not base64!"),
  );
  bad(
    "a salt with its padding stripped",
    (o) =>
      ((o.pin as Record<string, unknown>).salt = toBase64(
        new Uint8Array(16),
      ).replace(/=+$/, "")),
  );
  bad(
    "a hash that is a number",
    (o) => ((o.pin as Record<string, unknown>).hash = 5),
  );
  for (const iterations of [
    9_999,
    10_001,
    0,
    -1,
    "10000",
    10_000.5,
    null,
    Infinity,
  ]) {
    bad(
      `iterations = ${String(iterations)}`,
      (o) => ((o.pin as Record<string, unknown>).iterations = iterations),
    );
  }
  for (const alg of ["md5", "SHA1", "sha-1", "", null, 1, "sha512"])
    bad(
      `alg = ${String(alg)}`,
      (o) => ((o.pin as Record<string, unknown>).alg = alg),
    );
  bad(
    "a pin with an extra key",
    (o) => ((o.pin as Record<string, unknown>).x = 1),
  );
  bad(
    "a pin with a missing key",
    (o) => delete (o.pin as Record<string, unknown>).alg,
  );
  bad("a pin that is a string", (o) => (o.pin = "1234"));
  bad("a pin that is an array", (o) => (o.pin = []));
  bad(
    "a session that is not 32 lowercase hex",
    (o) => (o.lockedSession = "A".repeat(32)),
  );
  bad("a session of 31 characters", (o) => (o.lockedSession = "a".repeat(31)));
  bad("a session that is a number", (o) => (o.lockedSession = 5));

  it("refuses text that is not JSON, a truncated one, and a value that is not an object", () => {
    const full = encodeRecord(locked);
    for (const t of [
      full.slice(0, -1),
      full.slice(0, 20),
      "",
      "null",
      "[]",
      "1",
      '"x"',
      "{",
      full + "x",
      "NaN",
      '{"v":1,"enabled":true,"failures":NaN}',
      "{" + full.slice(1).replace('"v":1', '"v":1,"v":2'),
    ]) {
      expect(decodeRecord(t)).toBeNull();
    }
    for (const t of [undefined, null, 5, {}, []])
      expect(decodeRecord(t)).toBeNull();
  });
});

describe("a record that contradicts itself is unreadable even with its fields well formed (MUST 4)", () => {
  const incons = (label: string, record: Record<string, unknown>): void => {
    it(label, () =>
      expect(decodeRecord(text({ ...good(), ...record }))).toBeNull(),
    );
  };
  incons("the lock on with no PIN", {
    pin: null,
    failures: 0,
    lockedAtMs: 0,
    lockedUntilMs: 0,
    lockedAtElapsedMs: 0,
    lockedSession: "",
  });
  incons("a count with no PIN", {
    enabled: false,
    pin: null,
    lockedAtMs: 0,
    lockedUntilMs: 0,
    lockedAtElapsedMs: 0,
    lockedSession: "",
  });
  incons("a lockout with no count", { failures: 0 });
  incons("a lockout with no start", { lockedAtMs: 0 });
  incons("a lockout that ends before it starts", {
    lockedUntilMs: 1_699_999_999_000,
  });
  incons("a lockout that ends when it starts", {
    lockedUntilMs: 1_700_000_000_000,
  });
  incons("a lockout longer than the longest", {
    lockedUntilMs: 1_700_000_000_000 + 3_600_001,
  });
  incons("a lockout with no session", { lockedSession: "" });
  it("accepts a lockout of exactly the longest", () => {
    expect(
      decodeRecord(
        text({ ...good(), lockedUntilMs: 1_700_000_000_000 + 3_600_000 }),
      ),
    ).not.toBeNull();
  });
  incons("a start with no lockout", { lockedUntilMs: 0 });
  incons("a reading with no lockout", {
    lockedAtMs: 0,
    lockedUntilMs: 0,
    lockedSession: "",
  });
  incons("a session with no lockout", {
    lockedAtMs: 0,
    lockedUntilMs: 0,
    lockedAtElapsedMs: 0,
  });
});
