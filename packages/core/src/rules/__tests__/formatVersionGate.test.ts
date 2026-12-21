// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  minimalRules,
  readOk,
  textOf,
  withField,
} from "../../testing/rulesSupport";
import { readRulesText, type RulesResult } from "../reader";
import { SPREAD_DAY_END } from "../spreadDayEnd";
import {
  spreadsDayEnd,
  requiredVersion,
  writeVersion,
  matchesStudiosByFold2,
  newRulesWriteVersion,
} from "../types";
import {
  RULES_LIMITS,
  filterRuntime,
  filters,
  ordering,
  topLevel,
} from "../vocabulary";
import { writeRules } from "../writer";

// Ported from FormatVersionGateTest.kt. Kotlin's `UpdateRequired(5)` is `{ kind: "updateRequired", version: 5n }`.

function read(version: string): RulesResult {
  return readRulesText(`{"formatVersion":${version},"sources":"not a list"}`);
}

describe("FormatVersionGate", () => {
  it("aNewerVersionNeedsAnUpdateEvenWhenTheBodyIsUnreadable", () => {
    expect(read("8")).toEqual({ kind: "updateRequired", version: 8n });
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
        withField(minimalRules(), "formatVersion", 8),
        "somethingNew",
        "x",
      ),
    );
    expect(readRulesText(text)).toEqual({
      kind: "updateRequired",
      version: 8n,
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

  it("theSupportedVersionIsSeven", () => {
    expect(RULES_LIMITS.SUPPORTED_FORMAT_VERSION).toBe(7);
    expect(SPREAD_DAY_END.FORMAT_VERSION).toBe(5);
    expect(
      readRulesText(textOf(withField(minimalRules(), "formatVersion", 5))).kind,
    ).toBe("ok");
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

  // Version 5 (the spread day end) is a behaviour version: it knows the fields of version 4 and nothing more.
  it("aVersion5FileIsReadAndHeldAt5", () => {
    const text = textOf(
      withField(
        withField(
          withField(withField(minimalRules(), "formatVersion", 5), "ordering", {
            mode: "curated",
            repeatGapMinutes: 60,
          }),
          "filters",
          { tags: ["Tag A"] },
        ),
        "futureField",
        "x",
      ),
    );
    const rules = readOk(text);
    expect(rules.formatVersion).toBe(5);
    // requiredVersion never reports 5.
    expect(requiredVersion(rules)).toBe(3);
    expect(rules.ordering?.repeatGapMinutes).toBe(60);
    expect([...rules.extras.keys()]).toEqual(["futureField"]);
    const written = writeRules(rules);
    expect(readOk(written).formatVersion).toBe(5);
    // Byte for byte.
    expect(writeRules(readOk(written))).toBe(written);
    expect(
      readOk(textOf(withField(minimalRules(), "formatVersion", 5)))
        .formatVersion,
    ).toBe(5);
  });

  it("aVersion5FileKnowsExactlyTheFieldsOfVersion4", () => {
    expect(topLevel(5)).toEqual(topLevel(4));
    expect(ordering(5)).toEqual(ordering(4));
    expect(filters(5)).toEqual(filters(4));
    expect(filterRuntime(5)).toEqual(filterRuntime(4));
  });

  it("onlyAVersion5FileSpreadsTheDayEnd", () => {
    expect(
      spreadsDayEnd(
        readOk(textOf(withField(minimalRules(), "formatVersion", 5))),
      ),
    ).toBe(true);
    for (const version of [1, 2, 3, 4]) {
      expect(
        spreadsDayEnd(
          readOk(textOf(withField(minimalRules(), "formatVersion", version))),
        ),
      ).toBe(false);
    }
  });

  it("aVersion8FileIsNewer", () => {
    const text = textOf(withField(minimalRules(), "formatVersion", 8));
    expect(readRulesText(text)).toEqual({
      kind: "updateRequired",
      version: 8n,
    });
  });

  it("aVersion6FileReadsAndIsWrittenBackAtSix", () => {
    const rules = readOk(textOf(withField(minimalRules(), "formatVersion", 6)));
    expect(rules.formatVersion).toBe(6);
    expect(writeVersion(rules)).toBe(6);
    expect(spreadsDayEnd(rules)).toBe(true);
    expect(matchesStudiosByFold2(rules)).toBe(true);
    expect(newRulesWriteVersion(rules, null)).toBe(7);
    // A 6 file is never lowered, whatever the writer gates say.
    expect(newRulesWriteVersion(rules, 6, false, false, false)).toBe(6);
  });
});
