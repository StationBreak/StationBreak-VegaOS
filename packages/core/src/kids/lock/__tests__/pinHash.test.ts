// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  HASH_BYTES,
  PIN_ITERATIONS,
  SALT_BYTES,
  constantTimeEqual,
  fromBase64,
  isPin,
  toBase64,
} from "../pinHash";
import {
  DEFAULT_LOCKOUT_POLICY,
  lockoutAfter,
  triesLeft,
} from "../lockoutPolicy";

// MUST 10 (the PIN rule), the constant-time compare, strict base64, and the Fire's LockoutPolicy.

describe("the PIN rule (the Fire's isPin)", () => {
  it("is four ASCII digits and nothing else", () => {
    for (const ok of ["0000", "1234", "0042", "9999"])
      expect(isPin(ok)).toBe(true);
    const bad = [
      "",
      "123",
      "12345",
      "12a4",
      "١٢٣٤",
      "１２３４",
      " 1234",
      "12 4",
      "1234\n",
      "\n1234",
      "123\n",
      "12\u0000\u0000",
      "+123",
      "1e10",
      "-123",
    ];
    for (const b of bad) expect(isPin(b)).toBe(false);
    for (const b of [1234, null, undefined, ["1234"], { length: 4 }])
      expect(isPin(b)).toBe(false);
  });
  it("pins the constants", () => {
    expect([PIN_ITERATIONS, SALT_BYTES, HASH_BYTES]).toEqual([10_000, 16, 20]);
  });
});

describe("the constant-time compare", () => {
  it("is equal only for the same bytes, and a different length is not equal", () => {
    expect(
      constantTimeEqual(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 3])),
    ).toBe(true);
    expect(
      constantTimeEqual(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 4])),
    ).toBe(false);
    expect(
      constantTimeEqual(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2])),
    ).toBe(false);
    expect(constantTimeEqual(new Uint8Array([]), new Uint8Array([]))).toBe(
      true,
    );
    expect(constantTimeEqual(new Uint8Array([0]), new Uint8Array([]))).toBe(
      false,
    );
  });
  it("reads every byte of both arrays however early they differ (no early exit)", () => {
    const reads = { a: 0, b: 0 };
    const counting = (bytes: number[], key: "a" | "b"): Uint8Array =>
      new Proxy(new Uint8Array(bytes), {
        get(target, prop) {
          if (typeof prop === "string" && /^\d+$/.test(prop)) reads[key]++;
          return Reflect.get(target, prop) as unknown;
        },
      });
    const equal = constantTimeEqual(
      counting([9, 2, 3, 4, 5], "a"),
      counting([1, 2, 3, 4, 5], "b"),
    );
    expect(equal).toBe(false);
    expect(reads).toEqual({ a: 5, b: 5 });
  });
});

describe("strict base64", () => {
  it("round-trips every length", () => {
    for (let n = 0; n <= 40; n++) {
      const bytes = new Uint8Array(n).map((_, i) => (i * 53 + 7) & 255);
      expect(fromBase64(toBase64(bytes))).toEqual(bytes);
    }
  });
  it("refuses anything that is not canonical standard padded base64", () => {
    for (const bad of [
      "AAA",
      "AA=A",
      "AAAA=",
      "A===",
      "AA!A",
      "AB==",
      "AAB=",
      "AAAA\n",
      " AAAA",
      "AA-_",
      "====",
      5,
      null,
      undefined,
    ]) {
      expect(fromBase64(bad)).toBeNull();
    }
  });
});

describe("the lockout policy (the Fire's LockoutPolicy)", () => {
  const p = DEFAULT_LOCKOUT_POLICY;
  it("starts a lockout only at each fifth failure", () => {
    expect(lockoutAfter(p, 0)).toBeNull();
    expect(lockoutAfter(p, -5)).toBeNull();
    expect(lockoutAfter(p, 4)).toBeNull();
    expect(lockoutAfter(p, 5)).toBe(30_000);
    expect(lockoutAfter(p, 6)).toBeNull();
    expect(lockoutAfter(p, 10)).toBe(60_000);
    expect(lockoutAfter(p, 15)).toBe(120_000);
  });
  it("doubles from 30 s and never passes an hour", () => {
    const seen = [5, 10, 15, 20, 25, 30, 35, 40, 45, 50].map((n) =>
      lockoutAfter(p, n),
    );
    expect(seen).toEqual(
      [30, 60, 120, 240, 480, 960, 1920, 3600, 3600, 3600].map((s) => s * 1000),
    );
    expect(lockoutAfter(p, 2_147_483_645)).toBe(3_600_000);
  });
  it("counts the tries left to the next lockout", () => {
    expect([0, 1, 4, 5, 6, 9].map((n) => triesLeft(p, n))).toEqual([
      5, 4, 1, 5, 4, 1,
    ]);
  });
});
