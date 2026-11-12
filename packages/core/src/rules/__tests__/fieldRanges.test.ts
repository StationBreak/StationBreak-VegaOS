// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  PLACEHOLDER_ID,
  RawNumber,
  libraryJson,
  minimalRules,
  source,
  textWithRaw,
  withField,
  withoutField,
} from "../../testing/rulesSupport";
import { readRulesText } from "../reader";

// Ported from FieldRangesTest.kt. The reader checks what the JSON Schema checks (docs/rules-format.md says readers do
// not rely on the schema).

type Tree = Record<string, unknown>;

function timing(fields: Tree = {}): Tree {
  return withField(minimalRules(), "timing", {
    broadcastDay: { utcOffsetMinutes: 0 },
    ...fields,
  });
}

function day(fields: Tree): Tree {
  return withField(minimalRules(), "timing", { broadcastDay: fields });
}

function ok(rules: Tree): void {
  const text = textWithRaw(rules);
  expect([text, readRulesText(text).kind]).toEqual([text, "ok"]);
}

function bad(rules: Tree): void {
  const text = textWithRaw(rules);
  expect([text, readRulesText(text).kind]).toEqual([text, "invalid"]);
}

describe("FieldRanges", () => {
  it("blockLengthIsOneToOneHundred", () => {
    for (const n of [1, 2, 100]) ok(timing({ blockLength: n }));
    for (const n of [0, -1, 101]) bad(timing({ blockLength: n }));
    bad(timing({ blockLength: "2" }));
    bad(timing({ blockLength: 1.5 }));
  });

  it("epochHoursMustDivideTwentyFour", () => {
    for (const n of [1, 2, 3, 4, 6, 8, 12, 24]) ok(timing({ epochHours: n }));
    for (const n of [0, 5, 7, 9, 10, 18, 25, 48])
      bad(timing({ epochHours: n }));
  });

  it("alignToGridIsABoolean", () => {
    ok(timing({ alignToGrid: false }));
    bad(timing({ alignToGrid: "true" }));
    bad(timing({ alignToGrid: null }));
  });

  it("minRuntimeSecondsIsAWholeNumberFromOneToThirtySixHundred", () => {
    for (const n of [1, 60, 3599, 3600]) ok(timing({ minRuntimeSeconds: n }));
    for (const n of [0, -1, 3601, 1_000_000])
      bad(timing({ minRuntimeSeconds: n }));
    bad(timing({ minRuntimeSeconds: "60" }));
    bad(timing({ minRuntimeSeconds: 1.5 }));
    bad(timing({ minRuntimeSeconds: new RawNumber("60.0") }));
    bad(timing({ minRuntimeSeconds: null }));
  });

  it("graceHoursIsAWholeNumberFromZeroToFortyEight", () => {
    for (const n of [0, 1, 6, 47, 48]) ok(timing({ graceHours: n }));
    for (const n of [-1, 49, 100, 1_000_000]) bad(timing({ graceHours: n }));
    bad(timing({ graceHours: "6" }));
    bad(timing({ graceHours: 1.5 }));
    bad(timing({ graceHours: new RawNumber("6.0") }));
    bad(timing({ graceHours: null }));
  });

  it("gridMinutesIsFifteenThirtyOrSixty", () => {
    for (const n of [15, 30, 60]) ok(timing({ gridMinutes: n }));
    for (const n of [0, 1, 5, 10, 20, 45, 90, -30])
      bad(timing({ gridMinutes: n }));
    bad(timing({ gridMinutes: "30" }));
    bad(timing({ gridMinutes: 30.5 }));
    bad(timing({ gridMinutes: null }));
  });

  it("withAnHourlyGridTheDayMustStartOnTheHour", () => {
    function hourly(start: string | null): Tree {
      return withField(minimalRules(), "timing", {
        gridMinutes: 60,
        broadcastDay:
          start === null
            ? { utcOffsetMinutes: 0 }
            : { utcOffsetMinutes: 0, start },
      });
    }
    ok(hourly("06:00"));
    ok(hourly("00:00"));
    ok(hourly(null)); // the default start is 06:00
    bad(hourly("06:30"));
    bad(hourly("23:30"));
    // On the other grids a half-hour start is fine.
    for (const grid of [15, 30]) {
      ok(
        withField(minimalRules(), "timing", {
          gridMinutes: grid,
          broadcastDay: { utcOffsetMinutes: 0, start: "06:30" },
        }),
      );
    }
  });

  it("theUtcOffsetIsRequiredAMultipleOfFifteenAndInRange", () => {
    for (const n of [-720, -300, 0, 345, 840]) ok(day({ utcOffsetMinutes: n }));
    for (const n of [-735, 7, 855, 841, -721, 10])
      bad(day({ utcOffsetMinutes: n }));
    bad(day({ start: "06:00" }));
    bad(day({ utcOffsetMinutes: "0" }));
    bad(day({ utcOffsetMinutes: 0.5 }));
  });

  it("theBroadcastDayStartIsOnTheHourOrHalfHour", () => {
    for (const start of ["00:00", "06:00", "05:30", "23:30"]) {
      ok(day({ utcOffsetMinutes: 0, start }));
    }
    for (const start of ["06:10", "24:00", "6:00", "06:00:00", "", "0600"]) {
      bad(day({ utcOffsetMinutes: 0, start }));
    }
  });

  it("timingAndTheBroadcastDayAreRequired", () => {
    bad(withoutField(minimalRules(), "timing"));
    bad(withField(minimalRules(), "timing", {}));
    bad(withField(minimalRules(), "timing", "x"));
  });

  it("aYearRangeIsOneToNineThousandNineHundredNinetyNineAndNotBackwards", () => {
    function years(from: number, to: number): Tree {
      return withField(minimalRules(), "sources", [
        source("yearRange", { from, to }),
      ]);
    }
    ok(years(1990, 1999));
    ok(years(1, 9999));
    ok(years(2000, 2000));
    bad(years(1999, 1990));
    bad(years(0, 5));
    bad(years(1, 10000));
  });

  it("theRatingCeilingMustBeOnTheLadderSpelledExactly", () => {
    for (const r of ["TV-Y", "Approved", "PG-13", "TV-AO", "TV-Y7-FV"]) {
      ok(withField(minimalRules(), "maxRating", r));
    }
    for (const r of ["", "PG-14", "approved", "tv-14", "NR", " PG"]) {
      bad(withField(minimalRules(), "maxRating", r));
    }
    bad(withField(minimalRules(), "maxRating", null));
  });

  it("sourcesNeedAtLeastOneEntryAndTheRightShape", () => {
    bad(withField(minimalRules(), "sources", []));
    bad(withField(minimalRules(), "sources", "library"));
    bad(withoutField(minimalRules(), "sources"));
    bad(withField(minimalRules(), "sources", ["library"]));
    bad(withField(minimalRules(), "sources", [{ id: PLACEHOLDER_ID }]));
  });

  it("fillerNeedsItsFieldsEvenWhenItIsNotScheduled", () => {
    const library = libraryJson();
    bad(
      withField(minimalRules(), "filler", {
        mode: "betweenEveryN",
        source: library,
      }),
    );
    bad(withField(minimalRules(), "filler", { mode: "padToGrid" }));
    const zero = { mode: "betweenEveryN", every: 0, source: library };
    bad(withField(minimalRules(), "filler", zero));
    const genre = source("genre", { name: "x" });
    bad(withField(minimalRules(), "filler", { mode: "none", source: genre }));
    expect(
      readRulesText(
        textWithRaw(
          withField(minimalRules(), "filler", {
            mode: "betweenEveryN",
            every: 3,
            source: library,
          }),
        ),
      ).kind,
    ).toBe("unsupported");
  });

  it("aFieldOfTheWrongKindIsInvalid", () => {
    bad(withField(minimalRules(), "name", 5));
    bad(withField(minimalRules(), "ordering", "shuffle"));
    bad(withField(minimalRules(), "ordering", {}));
    bad(withField(minimalRules(), "exclusions", "x"));
    bad(withField(minimalRules(), "filler", "none"));
  });
});
