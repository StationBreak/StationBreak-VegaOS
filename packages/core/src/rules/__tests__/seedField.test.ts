// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { ExampleFiles } from "../../testing/exampleFiles";
import {
  minimalRules,
  readOk,
  textOf,
  withField,
  withoutField,
} from "../../testing/rulesSupport";
import { readRulesText } from "../reader";
import { writeRules } from "../writer";

// Ported from SeedFieldTest.kt.

function invalidReason(seed: unknown, missing = false): string {
  const rules = missing
    ? withoutField(minimalRules(), "seed")
    : withField(minimalRules(), "seed", seed);
  const result = readRulesText(textOf(rules));
  if (result.kind !== "invalid") {
    throw new Error(`seed ${JSON.stringify(seed)} was accepted`);
  }
  return result.reason;
}

describe("SeedField", () => {
  it("aMissingSeedIsAnInvalidFile", () => {
    expect(invalidReason(null, true)).toContain("seed");
  });

  it("aMalformedSeedIsAnInvalidFile", () => {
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
      "0x1",
      "18446744073709551616",
      "1" + "0".repeat(30),
    ];
    for (const text of bad) {
      expect([text, invalidReason(text).includes("seed")]).toEqual([
        text,
        true,
      ]);
    }
  });

  it("aSeedThatIsNotAStringIsInvalid", () => {
    const notStrings: unknown[] = [12345, 0, true, null, []];
    for (const element of notStrings) {
      expect([
        JSON.stringify(element),
        invalidReason(element).includes("seed"),
      ]).toEqual([JSON.stringify(element), true]);
    }
    expect(
      readRulesText(
        ExampleFiles.invalid.get("seed-not-a-string.json") as string,
      ).kind,
    ).toBe("invalid");
  });

  it("aCanonicalSeedIsAcceptedAndWrittenBackAsRead", () => {
    for (const text of [
      "0",
      "1",
      "9007199254740993",
      "13835058055282163712",
      "18446744073709551615",
    ]) {
      const rules = readOk(textOf(withField(minimalRules(), "seed", text)));
      expect(rules.seed.toString()).toBe(text);
      expect(writeRules(rules)).toContain(`"seed": "${text}"`);
    }
  });

  it("aSeedAboveTwoToTheFiftyThreeKeepsItsLowBits", () => {
    const text = "9007199254740993";
    expect(
      readOk(textOf(withField(minimalRules(), "seed", text))).seed.toString(),
    ).toBe(text);
  });
});
