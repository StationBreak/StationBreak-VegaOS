// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { ExampleFiles } from "../../testing/exampleFiles";
import {
  PLACEHOLDER_ID,
  minimalRules,
  readOk,
  rulesOf,
  textOf,
  withField,
} from "../../testing/rulesSupport";
import { parseSeed } from "../../primitives/seeds";
import { readRulesText } from "../reader";
import {
  effectiveAlignToGrid,
  effectiveBlockLength,
  effectiveEpochHours,
  effectiveGraceHours,
  effectiveGridMinutes,
  effectiveMinRuntimeSeconds,
  effectiveStart,
  fillerMode,
  NO_EXTRAS,
  orderingMode,
  type ChannelRules,
  type Source,
  type Timing,
} from "../types";
import { SOURCE_SEPARATOR, sourceEntry, writeRules } from "../writer";

// Ported from RulesRoundTripTest.kt and SourceEntryTest.kt, the tests whose subject is the writer. The Kotlin
// `ExampleFiles` copies are the published example files here (`../../testing/exampleFiles`). The Kotlin tests that only
// call the writer on the way through a reader test (V2ReaderTest, V3ReaderTest, JsonProfileTest and the like) are
// reader tests and are not ported with it.

function valid(name: string): string {
  const text = ExampleFiles.valid.get(name);
  if (text === undefined) throw new Error(`no example ${name}`);
  return text;
}

describe("RulesRoundTrip", () => {
  // Filler modes other than "none" are not scheduled by a version 1 reader, but the file is still read and kept.
  const notScheduled = new Set([
    "filler-pad-to-grid.json",
    "filler-between-every-n.json",
    "filler-tag-source.json",
    "full.json",
  ]);

  it("everyValidExampleReadsThenWritesIdenticalText", () => {
    expect(ExampleFiles.valid.size).toBeGreaterThan(0);
    for (const [name, text] of ExampleFiles.valid) {
      const result = readRulesText(text);
      const rules = rulesOf(result);
      if (rules === null) {
        throw new Error(`${name}: ${JSON.stringify(result)}`);
      }
      expect({ name, written: writeRules(rules) }).toEqual({
        name,
        written: text,
      });
    }
  });

  it("everyV2ExampleWritesBackIdentically", () => {
    expect(ExampleFiles.validV2.size).toBeGreaterThan(0);
    for (const [name, text] of ExampleFiles.validV2) {
      const rules = readOk(text);
      expect(rules.formatVersion).toBe(2);
      expect({ name, written: writeRules(rules) }).toEqual({
        name,
        written: text,
      });
    }
  });

  // Not in the Kotlin round trip test (its version 3 files are written back inside V3ReaderTest and
  // V3CompatibilityTest): the same check for the version 3 example files, which exercise the filters writer.
  it("everyV3ExampleWritesBackIdentically", () => {
    expect(ExampleFiles.validV3.size).toBeGreaterThan(0);
    for (const [name, text] of ExampleFiles.validV3) {
      const rules = readOk(text);
      expect(rules.formatVersion).toBe(3);
      expect({ name, written: writeRules(rules) }).toEqual({
        name,
        written: text,
      });
    }
  });

  it("everyValidExampleReadsAsOkExceptTheUnscheduledFillerModes", () => {
    for (const [name, text] of ExampleFiles.valid) {
      const result = readRulesText(text);
      expect({
        name,
        kind: result.kind,
      }).toEqual({
        name,
        kind: notScheduled.has(name) ? "unsupported" : "ok",
      });
    }
  });

  it("aHighBitSeedIsWrittenBackExactly", () => {
    const rules = readOk(valid("genre-with-max-rating.json"));
    expect(rules.seed).toBe(parseSeed("13835058055282163712"));
    expect(writeRules(rules)).toContain('"seed": "13835058055282163712"');
    const largest = readOk(valid("tag.json"));
    expect(largest.seed).toBe(18446744073709551615n);
    expect(writeRules(largest)).toContain('"seed": "18446744073709551615"');
  });

  it("theTypedFieldsCarryWhatTheFileSays", () => {
    const rules = readOk(valid("exclusion.json"));
    expect(rules.formatVersion).toBe(1);
    expect(rules.name).toBe("Comedy, Minus One");
    expect(rules.sources.length).toBe(2);
    expect(rules.exclusions?.length).toBe(6);
    expect(rules.sources[0].kind).toBe("genre");
    const year = rules.exclusions?.[4];
    expect(year).toEqual({
      kind: "yearRange",
      from: 1900,
      to: 1969,
      extras: NO_EXTRAS,
    });
    expect(orderingMode(rules)).toBe("shuffle");
    expect(effectiveBlockLength(rules.timing)).toBe(1);
    expect(effectiveAlignToGrid(rules.timing)).toBe(true);
    expect(effectiveEpochHours(rules.timing)).toBe(24);
    expect(effectiveStart(rules.timing.broadcastDay)).toBe("06:00");
    expect(effectiveGraceHours(rules.timing)).toBe(6);
    expect(effectiveGridMinutes(rules.timing)).toBe(30);
  });

  it("graceAndGridDefaultWhenAbsentAndAreNotInventedOnWrite", () => {
    const rules = readOk(valid("library-only.json"));
    expect(rules.timing.graceHours).toBeNull();
    expect(rules.timing.gridMinutes).toBeNull();
    expect(effectiveGraceHours(rules.timing)).toBe(6);
    expect(effectiveGridMinutes(rules.timing)).toBe(30);
    expect(rules.timing.minRuntimeSeconds).toBeNull();
    expect(effectiveMinRuntimeSeconds(rules.timing)).toBe(60);
    const written = writeRules(rules);
    expect(
      !written.includes("graceHours") && !written.includes("gridMinutes"),
    ).toBe(true);
    expect(!written.includes("minRuntimeSeconds")).toBe(true);
  });

  it("graceAndGridTravelInTheRulesAndComeBackOut", () => {
    const text = valid("timing-grid-and-grace.json");
    const rules = readOk(text);
    expect(rules.timing.graceHours).toBe(12);
    expect(rules.timing.gridMinutes).toBe(60);
    expect(rules.timing.minRuntimeSeconds).toBe(90);
    expect(effectiveGraceHours(rules.timing)).toBe(12);
    expect(effectiveGridMinutes(rules.timing)).toBe(60);
    expect(new Set(rules.timing.extras.keys())).toEqual(new Set());
    expect(writeRules(rules)).toBe(text);
  });

  it("aGraceOfZeroIsKeptAndWrittenBack", () => {
    const day = { utcOffsetMinutes: 0 };
    const timing = { graceHours: 0, broadcastDay: day };
    const rules = readOk(textOf(withField(minimalRules(), "timing", timing)));
    expect(rules.timing.graceHours).toBe(0);
    expect(effectiveGraceHours(rules.timing)).toBe(0);
    expect(writeRules(rules)).toContain('"graceHours": 0');
  });

  it("theDefaultsApplyWhenAFieldIsAbsentAndTheFieldIsNotInventedOnWrite", () => {
    const rules = readOk(valid("library-only.json"));
    expect(rules.ordering).toBeNull();
    expect(rules.filler).toBeNull();
    expect(fillerMode(rules)).toBe("none");
    expect(!writeRules(rules).includes("ordering")).toBe(true);
  });

  it("theFullExampleKeepsEverySection", () => {
    const rules = rulesOf(readRulesText(valid("full.json")));
    if (rules === null) throw new Error("full.json did not decode");
    expect(orderingMode(rules)).toBe("randomInOrder");
    expect(rules.maxRating).toBe("TV-Y7");
    expect(rules.timing.broadcastDay.utcOffsetMinutes).toBe(-300);
    expect(fillerMode(rules)).toBe("betweenEveryN");
    expect(rules.filler?.every).toBe(3);
    expect(rules.filler?.source).toEqual({
      kind: "tag",
      name: "Station IDs",
      extras: NO_EXTRAS,
    });
  });

  it("aHundredEmojiNameCountsAsOneHundredCodePoints", () => {
    const rules = readOk(valid("name-100-code-points.json"));
    expect(rules.name?.length).toBe(200);
  });
});

/** A source's entry text is exactly what it adds to the written rules, so sizes add up source by source. */
describe("SourceEntry", () => {
  const id = PLACEHOLDER_ID;

  const extras = new Map([["x-note", "kept"]]) as Timing["extras"];

  const sources: readonly Source[] = [
    { kind: "genre", name: "Comedy", extras: NO_EXTRAS },
    { kind: "collection", id, extras: NO_EXTRAS },
    { kind: "studio", name: 'Studio "A" \\ é', extras: NO_EXTRAS },
    { kind: "tag", name: "tag", extras },
    { kind: "yearRange", from: 1980, to: 1989, extras: NO_EXTRAS },
    { kind: "series", id, extras: NO_EXTRAS },
    { kind: "item", id, extras: NO_EXTRAS },
    { kind: "library", id, extras: NO_EXTRAS },
  ];

  function rulesWith(list: readonly Source[]): ChannelRules {
    return {
      formatVersion: 3,
      name: "Entries",
      seed: 7n,
      sources: list,
      exclusions: null,
      maxRating: null,
      ordering: null,
      timing: {
        blockLength: null,
        alignToGrid: false,
        epochHours: null,
        graceHours: null,
        gridMinutes: null,
        minRuntimeSeconds: null,
        broadcastDay: {
          utcOffsetMinutes: 0,
          start: "06:00",
          extras: NO_EXTRAS,
        },
        extras: NO_EXTRAS,
      },
      filler: null,
      filters: null,
      extras: NO_EXTRAS,
    };
  }

  it("theEntriesJoinedAreTheWrittenSourcesList", () => {
    const written = writeRules(rulesWith(sources));
    const joined = sources.map(sourceEntry).join(SOURCE_SEPARATOR);
    expect(written).toContain(`"sources": [\n${joined}\n  ]`);
  });

  it("eachSourceAddsItsSeparatorAndEntry", () => {
    const first = writeRules(rulesWith(sources.slice(0, 1)));
    let size = first.length;
    for (let count = 2; count <= sources.length; count++) {
      size += SOURCE_SEPARATOR.length + sourceEntry(sources[count - 1]).length;
      expect({
        count,
        length: writeRules(rulesWith(sources.slice(0, count))).length,
      }).toEqual({ count, length: size });
    }
  });
});
