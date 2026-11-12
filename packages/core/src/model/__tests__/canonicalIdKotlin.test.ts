// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { normaliseId, strictId } from "../../primitives/canonicalId";

// Ported from CanonicalIdTest.kt. Kotlin's `CanonicalId.parse` / `parseOrNull` are `normaliseId` (null where parse throws
// "An ID is 32 hexadecimal characters"), and `parseCanonicalOrNull` is `strictId`.

const canonical = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

describe("CanonicalId", () => {
  it("aLowerCaseThirtyTwoHexIdStays", () => {
    expect(normaliseId(canonical)).toBe(canonical);
    expect(normaliseId("0123456789abcdef0123456789abcdef")).toBe(
      "0123456789abcdef0123456789abcdef",
    );
  });

  it("hyphenatedUpperCaseAndBracedFormsNormalise", () => {
    expect(normaliseId("aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa")).toBe(canonical);
    expect(normaliseId("AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA")).toBe(canonical);
    expect(normaliseId("{AAAAAAAA-AAAA-AAAA-AAAA-AAAAAAAAAAAA}")).toBe(
      canonical,
    );
  });

  it("wrongLengthNonHexAndBlankAreRejectedWithAPlainMessage", () => {
    const bad = [
      "a".repeat(31),
      "a".repeat(33),
      "g".repeat(32),
      "",
      "   ",
      "{" + "a".repeat(32),
      "a".repeat(32) + "}",
      "a b" + "a".repeat(29),
      "é" + "a".repeat(31),
    ];
    for (const raw of bad) {
      expect([`accepted '${raw}'`, normaliseId(raw)]).toEqual([
        `accepted '${raw}'`,
        null,
      ]);
    }
  });

  it("strictParseKeepsOnlyTheCanonicalForm", () => {
    expect(strictId(canonical)).toBe(canonical);
    expect(strictId("AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA")).toBeNull();
    expect(strictId("aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa")).toBeNull();
    expect(strictId("{" + canonical + "}")).toBeNull();
  });

  it("printsItsValue", () => {
    // A canonical ID is its own text here.
    expect(String(normaliseId(canonical))).toBe(canonical);
  });
});
