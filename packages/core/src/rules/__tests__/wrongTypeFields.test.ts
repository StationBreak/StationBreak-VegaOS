// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { ExampleFiles } from "../../testing/exampleFiles";
import {
  PLACEHOLDER_ID,
  minimalRules,
  source,
  textOf,
  withField,
} from "../../testing/rulesSupport";
import { readRulesText } from "../reader";

// Ported from WrongTypeFieldsTest.kt. The general invalid-value rule of docs/rules-format.md (JSON profile): a known
// field whose value has the wrong JSON type, is `null`, or is outside its range makes the file invalid. A reader never
// clamps, rounds, or replaces a bad value with the default. Every known field is tried with every wrong type.

const aNull: unknown = null;
const aBool: unknown = true;
const aNumber: unknown = 1;
const aFraction: unknown = 1.5;
const aString: unknown = "1";
const anArray: unknown = [];
const anObject: unknown = {};

const badForInt = [aNull, aBool, aString, aFraction, anArray, anObject];
const badForString = [aNull, aBool, aNumber, anArray, anObject];
const badForBoolean = [aNull, aString, "true", aNumber, 0, anArray, anObject];
const badForObject = [aNull, aBool, aNumber, aString, anArray];
const badForArray = [aNull, aBool, aNumber, aString, anObject];

type Tree = Record<string, unknown>;

function timing(fields: Tree = {}): Tree {
  return withField(minimalRules(), "timing", {
    broadcastDay: { utcOffsetMinutes: 0 },
    ...fields,
  });
}

function withSource(fields: Tree): Tree {
  return withField(minimalRules(), "sources", [fields]);
}

function filler(fields: Tree): Tree {
  return withField(minimalRules(), "filler", fields);
}

function fillerSource(): Tree {
  return source("library", { id: PLACEHOLDER_ID });
}

function rejectsAll(
  field: string,
  values: readonly unknown[],
  build: (value: unknown) => Tree,
): void {
  for (const value of values) {
    const text = textOf(build(value));
    const result = readRulesText(text);
    const label = `${field} = ${JSON.stringify(value)} should be invalid, got ${result.kind}`;
    expect([label, result.kind]).toEqual([label, "invalid"]);
  }
}

describe("WrongTypeFields", () => {
  it("topLevelFields", () => {
    rejectsAll("formatVersion", badForInt, (it) =>
      withField(minimalRules(), "formatVersion", it),
    );
    rejectsAll("name", badForString, (it) =>
      withField(minimalRules(), "name", it),
    );
    rejectsAll("seed", badForString, (it) =>
      withField(minimalRules(), "seed", it),
    );
    rejectsAll("sources", badForArray, (it) =>
      withField(minimalRules(), "sources", it),
    );
    rejectsAll("exclusions", badForArray, (it) =>
      withField(minimalRules(), "exclusions", it),
    );
    rejectsAll("maxRating", badForString, (it) =>
      withField(minimalRules(), "maxRating", it),
    );
    rejectsAll("ordering", badForObject, (it) =>
      withField(minimalRules(), "ordering", it),
    );
    rejectsAll("ordering.mode", badForString, (it) =>
      withField(minimalRules(), "ordering", { mode: it }),
    );
    rejectsAll("timing", badForObject, (it) =>
      withField(minimalRules(), "timing", it),
    );
    rejectsAll("filler", badForObject, (it) =>
      withField(minimalRules(), "filler", it),
    );
  });

  it("timingFields", () => {
    for (const field of [
      "blockLength",
      "epochHours",
      "graceHours",
      "gridMinutes",
      "minRuntimeSeconds",
    ]) {
      rejectsAll(`timing.${field}`, badForInt, (it) => timing({ [field]: it }));
    }
    rejectsAll("timing.alignToGrid", badForBoolean, (it) =>
      timing({ alignToGrid: it }),
    );
    rejectsAll("timing.broadcastDay", badForObject, (it) =>
      withField(minimalRules(), "timing", { broadcastDay: it }),
    );
    rejectsAll("utcOffsetMinutes", badForInt, (it) =>
      withField(minimalRules(), "timing", {
        broadcastDay: { utcOffsetMinutes: it },
      }),
    );
    rejectsAll("start", badForString, (it) =>
      withField(minimalRules(), "timing", {
        broadcastDay: { utcOffsetMinutes: 0, start: it },
      }),
    );
  });

  it("sourceFields", () => {
    rejectsAll("source", badForObject, (it) =>
      withField(minimalRules(), "sources", [it]),
    );
    rejectsAll("source.type", badForString, (it) =>
      withSource({ type: it, id: PLACEHOLDER_ID }),
    );
    rejectsAll("source.id", badForString, (it) =>
      withSource({ type: "library", id: it }),
    );
    rejectsAll("source.name", badForString, (it) =>
      withSource({ type: "genre", name: it }),
    );
    rejectsAll("source.from", badForInt, (it) =>
      withSource({ type: "yearRange", from: it, to: 2000 }),
    );
    rejectsAll("source.to", badForInt, (it) =>
      withSource({ type: "yearRange", from: 1990, to: it }),
    );
    rejectsAll("exclusion", badForObject, (it) =>
      withField(minimalRules(), "exclusions", [it]),
    );
    rejectsAll("exclusion.name", badForString, (it) =>
      withField(minimalRules(), "exclusions", [source("tag", { name: it })]),
    );
  });

  it("fillerFields", () => {
    rejectsAll("filler.mode", badForString, (it) => filler({ mode: it }));
    rejectsAll("filler.every", badForInt, (it) =>
      filler({ mode: "betweenEveryN", every: it, source: fillerSource() }),
    );
    rejectsAll("filler.source", badForObject, (it) =>
      filler({ mode: "padToGrid", source: it }),
    );
    rejectsAll("filler.source.type", badForString, (it) =>
      filler({ mode: "padToGrid", source: { type: it, id: PLACEHOLDER_ID } }),
    );
  });

  it("outOfRangeValuesAreNeverClamped", () => {
    const ranged: [string, number[]][] = [
      ["blockLength", [0, 101, -1]],
      ["epochHours", [0, 5, 25]],
      ["graceHours", [-1, 49]],
      ["gridMinutes", [0, 10, 45, 90]],
      ["minRuntimeSeconds", [0, 3601]],
    ];
    for (const [field, values] of ranged) {
      rejectsAll(`timing.${field}`, values, (it) => timing({ [field]: it }));
    }
    expect(
      readRulesText(textOf(withField(minimalRules(), "maxRating", "PG-99")))
        .kind,
    ).toBe("invalid");
    expect(
      readRulesText(textOf(withField(minimalRules(), "name", ""))).kind,
    ).toBe("invalid");
  });

  it("theInvalidExamplesForTheGeneralRuleAreInvalid", () => {
    const stems = [
      "block-length-0",
      "block-length-101",
      "max-rating-null",
      "align-to-grid-string",
    ];
    for (const name of stems.map((it) => `${it}.json`)) {
      const result = readRulesText(ExampleFiles.invalid.get(name) as string);
      expect([`${name} should be invalid`, result.kind]).toEqual([
        `${name} should be invalid`,
        "invalid",
      ]);
    }
  });
});
