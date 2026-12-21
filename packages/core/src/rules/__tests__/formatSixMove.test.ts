// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
// The move test and the one-time move to format 6. Ported from FormatSixMoveTest.kt.

import {
  minimalRules,
  readOk,
  source,
  textOf,
  withField,
} from "../../testing/rulesSupport";
import { atFormat6 } from "../formatSixMove";
import { matchesStudiosByFold2, spreadsDayEnd } from "../types";
import { writeRules } from "../writer";

type Tree = Record<string, unknown>;

const at = (version: number, mode: string): Tree =>
  withField(
    withField(minimalRules(), "formatVersion", version),
    "ordering",
    { mode },
  );

const read = (file: Tree) => readOk(textOf(file));

// The version each ordering mode is first known at.
const MODES: readonly [string, number][] = [
  ["shuffle", 1],
  ["chronological", 1],
  ["rotation", 2],
  ["inOrder", 2],
  ["curated", 3],
];

/** A file that fails the test keeps its version, byte for byte. */
function staysPut(file: Tree, version: number): void {
  const before = read(file);
  expect(before.formatVersion).toBe(version);
  expect(atFormat6(before)).toBe(before);
  expect(writeRules(atFormat6(before))).toBe(writeRules(before));
}

describe("FormatSixMove", () => {
  it("everyModeAtEveryVersionMovesToSixOnce", () => {
    for (const [mode, from] of MODES) {
      for (let version = from; version <= 5; version++) {
        const before = read(at(version, mode));
        const moved = atFormat6(before);
        expect(moved).toEqual({ ...before, formatVersion: 6 });
        expect(atFormat6(before)).toBe(moved);
        expect(atFormat6(moved)).toBe(moved);
      }
    }
  });

  it("aFileWithNoOrderingMovesToo", () => {
    expect(atFormat6(read(minimalRules())).formatVersion).toBe(6);
  });

  it("aVersion6FileIsLeftAlone", () => {
    const six = read(at(6, "curated"));
    expect(atFormat6(six)).toBe(six);
  });

  it("aV1FileWithDormantFiltersStaysAt1", () => {
    staysPut(
      withField(minimalRules(), "filters", { genres: ["Drama"] }),
      1,
    );
    staysPut(
      withField(minimalRules(), "filters", { tags: ["Tag A"] }),
      1,
    );
  });

  it("aV1FileWithADormantCapsAndATwelveHourEpochStaysAt1", () => {
    staysPut(
      withField(
        withField(
          minimalRules(),
          "ordering",
          { mode: "shuffle", caps: { series: 2 } },
        ),
        "timing",
        { epochHours: 12, broadcastDay: { utcOffsetMinutes: 0 } },
      ),
      1,
    );
  });

  it("aV2FileWithADormantExtraStaysAt2", () => {
    const two = withField(minimalRules(), "formatVersion", 2);
    staysPut(
      withField(
        two,
        "ordering",
        { mode: "rotation", pairUpToMinutes: -5 },
      ),
      2,
    );
    staysPut(
      withField(
        two,
        "ordering",
        { mode: "inOrder", repeatGapMinutes: 90 },
      ),
      2,
    );
  });

  it("anUnknownFieldNobodyKnowsDoesNotStopTheMove", () => {
    const before = read(withField(at(5, "shuffle"), "futureField", 1));
    expect(atFormat6(before).formatVersion).toBe(6);
    expect([...atFormat6(before).extras.keys()]).toEqual(["futureField"]);
  });

  it("aMoveGivesTheBehavioursOfFormats4And5", () => {
    const three = read(
      withField(
        withField(minimalRules(), "formatVersion", 3),
        "exclusions",
        [source("studio", { name: "Studio A" })],
      ),
    );
    expect(matchesStudiosByFold2(three)).toBe(false);
    expect(spreadsDayEnd(three)).toBe(false);
    const moved = atFormat6(three);
    expect(matchesStudiosByFold2(moved)).toBe(true);
    expect(spreadsDayEnd(moved)).toBe(true);
  });
});
