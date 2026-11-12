// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { parseSeed } from "../../primitives/seeds";

// Ported from SeedTest.kt. A seed is a bigint here: `parseSeed` is `Seed.parseOrNull` (null for what `Seed.parse` throws
// on), and the canonical text is `toString()`.

describe("Seed", () => {
  it("acceptsZeroAndTheMaximum", () => {
    expect(parseSeed("0")).toBe(0n);
    expect(parseSeed("18446744073709551615")).toBe(18446744073709551615n);
    expect(parseSeed("13835058055282163712")).toBe(13835058055282163712n);
  });

  it("formatsBackExactlyAsRead", () => {
    for (const text of [
      "0",
      "7",
      "42",
      "13835058055282163712",
      "18446744073709551615",
    ]) {
      expect((parseSeed(text) as bigint).toString()).toBe(text);
    }
  });

  it("rejectsEverythingButTheCanonicalDecimalForm", () => {
    const bad = [
      "007",
      "00",
      "-1",
      "+1",
      "abc",
      "",
      " 1",
      "1 ",
      "1.0",
      "1e3",
      "0x10",
      "١٢٣",
      "18446744073709551616",
      "99999999999999999999",
      "100000000000000000000",
      "1" + "0".repeat(40),
    ];
    for (const text of bad) {
      expect([`accepted '${text}'`, parseSeed(text)]).toEqual([
        `accepted '${text}'`,
        null,
      ]);
    }
  });

  it("keepsTheHighBit", () => {
    expect((9223372036854775807n + 1n).toString()).toBe("9223372036854775808");
    expect(parseSeed("9223372036854775808")).toBe(9223372036854775808n);
  });
});
