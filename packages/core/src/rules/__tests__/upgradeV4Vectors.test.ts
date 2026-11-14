// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
// Ported from UpgradeV4VectorsTest.kt. `docs/rules-format/vectors/upgrade-v4.json` (ADR-0026, Versioning) under both
// gate settings: a read upgrades a studio file that says 3 only once the gate has passed, a save writes at the write
// version, and doing either twice changes nothing more.
import { readOk, textOf } from "../../testing/rulesSupport";
import { loadVectorFile } from "../../testing/vectors";
import { parseStrictJson } from "../strictJson";
import type { JsonValue } from "../strictJson";
import { normalised, upgradedToStudioFold2 } from "../types";
import type { ChannelRules } from "../types";
import { writeRules } from "../writer";

interface UpgradeCase {
  readonly name: string;
  readonly operation: string;
  readonly input: Record<string, unknown>;
  readonly beforeGate: Record<string, unknown>;
  readonly afterGate: Record<string, unknown>;
}

const { cases } = loadVectorFile<{ cases: UpgradeCase[] }>("upgrade-v4.json");

const readCases = cases.filter((each) => each.operation === "read");

/** What `operation` does to the rules under the gate: the same two operations the Kotlin test applies. */
function outOf(
  operation: string,
  rules: ChannelRules,
  gatePassed: boolean,
): ChannelRules {
  switch (operation) {
    case "read":
      return upgradedToStudioFold2(rules, gatePassed);
    case "save":
      return normalised(rules, gatePassed);
    default:
      throw new Error(`unknown operation ${operation}`);
  }
}

/** The rules after `operation`, as the writer puts them out. */
function apply(operation: string, input: string, gatePassed: boolean): string {
  return writeRules(outOf(operation, readOk(input), gatePassed));
}

/** A vector's object as the `JsonValue` the reader and writer use, for a structural comparison. */
function jsonOf(value: Record<string, unknown>): JsonValue {
  return parseStrictJson(textOf(value));
}

describe("UpgradeV4Vectors", () => {
  it("theFileHasTheCasesTheAdrAsks", () => {
    expect(cases.length).toBeGreaterThanOrEqual(10);
    // Case names are unique.
    expect(new Set(cases.map((each) => each.name)).size).toBe(cases.length);
    expect(cases.some((each) => each.operation === "save")).toBe(true);
  });

  it.each(cases)(
    "everyCaseGivesItsOutputBeforeAndAfterTheGate: $name",
    (one: UpgradeCase) => {
      const input = textOf(one.input);
      for (const { gate, key } of [
        { gate: false, key: "beforeGate" as const },
        { gate: true, key: "afterGate" as const },
      ]) {
        const once = apply(one.operation, input, gate);
        expect(parseStrictJson(once)).toEqual(jsonOf(one[key]));
        const twice = apply(one.operation, once, gate);
        expect(parseStrictJson(twice)).toEqual(parseStrictJson(once));
      }
    },
  );

  it.each(readCases)(
    "theAppDefaultIsAfterTheGate: $name",
    (one: UpgradeCase) => {
      const rules = readOk(textOf(one.input));
      const written = parseStrictJson(writeRules(upgradedToStudioFold2(rules)));
      expect(written).toEqual(jsonOf(one.afterGate));
    },
  );
});
