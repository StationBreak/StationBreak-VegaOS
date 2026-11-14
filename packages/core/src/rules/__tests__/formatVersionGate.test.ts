// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { minimalRules, textOf, withField } from "../../testing/rulesSupport";
import { readRulesText, type RulesResult } from "../reader";
import { RULES_LIMITS } from "../vocabulary";

// Ported from FormatVersionGateTest.kt. Kotlin's `UpdateRequired(5)` is `{ kind: "updateRequired", version: 5n }`.

function read(version: string): RulesResult {
  return readRulesText(`{"formatVersion":${version},"sources":"not a list"}`);
}

describe("FormatVersionGate", () => {
  it("aNewerVersionNeedsAnUpdateEvenWhenTheBodyIsUnreadable", () => {
    expect(read("5")).toEqual({ kind: "updateRequired", version: 5n });
    expect(read("2147483647")).toEqual({
      kind: "updateRequired",
      version: 2147483647n,
    });
    expect(read("4294967296")).toEqual({
      kind: "updateRequired",
      version: 4294967296n,
    });
  });

  it("aVersionTooBigForAnyIntegerStillNeedsAnUpdate", () => {
    expect(read("99999999999999999999999").kind).toBe("updateRequired");
  });

  it("aNewerVersionWithAValidBodyIsNotReadAnyFurther", () => {
    const text = textOf(
      withField(
        withField(minimalRules(), "formatVersion", 5),
        "somethingNew",
        "x",
      ),
    );
    expect(readRulesText(text)).toEqual({
      kind: "updateRequired",
      version: 5n,
    });
  });

  it("theCurrentVersionWithABodyOfTheWrongShapeIsInvalidNotUpdateRequired", () => {
    expect(read("1").kind).toBe("invalid");
  });

  it("aMissingOrNonIntegerVersionIsInvalid", () => {
    const bad = [
      "null",
      '"1"',
      '"2"',
      "1.5",
      "1.0",
      "2.0",
      "1e0",
      "true",
      "[]",
      "{}",
      "0",
      "-1",
      "-99999999999999999999999",
    ];
    for (const version of bad) {
      expect([version, read(version).kind]).toEqual([version, "invalid"]);
    }
    expect(readRulesText('{"sources":[]}').kind).toBe("invalid");
  });

  it("textThatIsNotARulesObjectIsInvalid", () => {
    for (const text of [
      "",
      "   ",
      "not json",
      "{",
      "[]",
      "null",
      "42",
      '"x"',
      '{"formatVersion":2',
    ]) {
      expect([text, readRulesText(text).kind]).toEqual([text, "invalid"]);
    }
  });

  it("theSupportedVersionIsFour", () => {
    expect(RULES_LIMITS.SUPPORTED_FORMAT_VERSION).toBe(4);
    expect(
      readRulesText(textOf(withField(minimalRules(), "formatVersion", 4))).kind,
    ).toBe("ok");
    expect(
      readRulesText(textOf(withField(minimalRules(), "formatVersion", 3))).kind,
    ).toBe("ok");
    expect(readRulesText(textOf(minimalRules())).kind).toBe("ok");
    expect(
      readRulesText(textOf(withField(minimalRules(), "formatVersion", 2))).kind,
    ).toBe("ok");
  });

  it("anInvalidReasonHoldsNoFileContent", () => {
    const result = readRulesText(
      '{"formatVersion":1,"seed":"SECRET-TOKEN","sources":[]}',
    );
    expect(result.kind).toBe("invalid");
    if (result.kind === "invalid") {
      expect(result.reason.includes("SECRET-TOKEN")).toBe(false);
    }
  });
});
