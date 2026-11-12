// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { canonicalId } from "../../model/types";
import {
  PLACEHOLDER_ID,
  copyRules,
  minimalRules,
  readOk,
  textOf,
} from "../../testing/rulesSupport";
import { Src, orderingOf } from "../../testing/snapshots";
import type { JsonObject } from "../strictJson";
import {
  NO_EXTRAS,
  checkBroadcastDay,
  checkFiller,
  checkOrdering,
  checkSource,
  checkTiming,
  type Filler,
  type Source,
} from "../types";
import { RulesTypeError, topLevel } from "../vocabulary";
import { writeRules } from "../writer";

// Ported from InvariantsTest.kt. The types cannot hold what the writer must not emit: every rule the reader checks is
// also checked on construction. Kotlin's `init` checks are the `check…` functions here, and a data class `copy` is a
// spread followed by the check (`copyRules` for rules, the `check…` itself for a part).

const base = readOk(textOf(minimalRules()));
const id = canonicalId(PLACEHOLDER_ID);

function extras(...keys: string[]): JsonObject {
  return new Map(
    keys.map((key) => [key, { kind: "number" as const, text: "1" }]),
  );
}

function rejects(build: () => unknown): void {
  expect(build).toThrow(RulesTypeError);
}

function filler(
  mode: Filler["mode"],
  every: number | null,
  source: Source | null,
  fillerExtras: JsonObject = NO_EXTRAS,
): Filler {
  return { mode, every, source, extras: fillerExtras };
}

function timingWith(changes: Partial<typeof base.timing>) {
  const timing = { ...base.timing, ...changes };
  checkTiming(timing);
  return timing;
}

describe("Invariants", () => {
  it("rulesNeedTheSupportedVersionAndAtLeastOneSource", () => {
    rejects(() => copyRules(base, { formatVersion: 4 }));
    rejects(() => copyRules(base, { formatVersion: 0 }));
    rejects(() => copyRules(base, { sources: [] }));
    rejects(() =>
      copyRules(base, {
        sources: Array.from({ length: 257 }, () => Src.library(id)),
      }),
    );
    rejects(() =>
      copyRules(base, {
        exclusions: Array.from({ length: 257 }, () => Src.library(id)),
      }),
    );
  });

  it("theNameAndTheRatingAreChecked", () => {
    rejects(() => copyRules(base, { name: "" }));
    rejects(() => copyRules(base, { name: "a".repeat(101) }));
    rejects(() => copyRules(base, { name: "a\uD800b" }));
    rejects(() => copyRules(base, { maxRating: "PG-14" }));
  });

  it("extrasCannotCollideWithKnownKeys", () => {
    for (const key of topLevel(1)) {
      rejects(() => copyRules(base, { extras: extras(key) }));
    }
    for (const key of topLevel(2)) {
      rejects(() => copyRules(base, { formatVersion: 2, extras: extras(key) }));
    }
    rejects(() => checkSource({ kind: "library", id, extras: extras("type") }));
    rejects(() => checkSource({ kind: "library", id, extras: extras("id") }));
    rejects(() =>
      checkSource({ kind: "genre", name: "x", extras: extras("name") }),
    );
    rejects(() =>
      checkSource({
        kind: "yearRange",
        from: 1,
        to: 2,
        extras: extras("from"),
      }),
    );
    rejects(() =>
      checkOrdering({ ...orderingOf("shuffle"), extras: extras("mode") }),
    );
    rejects(() => timingWith({ extras: extras("broadcastDay") }));
    rejects(() =>
      checkBroadcastDay({
        ...base.timing.broadcastDay,
        extras: extras("start"),
      }),
    );
    rejects(() => checkFiller(filler("none", null, null, extras("source"))));
  });

  it("sourcesAreChecked", () => {
    rejects(() => checkSource(Src.genre("")));
    rejects(() => checkSource(Src.tag("a".repeat(257))));
    rejects(() => checkSource(Src.tag("\uDC00")));
    rejects(() => checkSource(Src.yearRange(0, 5)));
    rejects(() => checkSource(Src.yearRange(1, 10000)));
    rejects(() => checkSource(Src.yearRange(1999, 1990)));
  });

  it("timingIsChecked", () => {
    rejects(() => timingWith({ blockLength: 0 }));
    rejects(() => timingWith({ blockLength: 101 }));
    rejects(() => timingWith({ epochHours: 5 }));
    rejects(() => timingWith({ graceHours: -1 }));
    rejects(() => timingWith({ graceHours: 49 }));
    rejects(() => timingWith({ minRuntimeSeconds: 0 }));
    rejects(() => timingWith({ minRuntimeSeconds: 3601 }));
    rejects(() => timingWith({ gridMinutes: 20 }));
    rejects(() => timingWith({ gridMinutes: 0 }));
    rejects(() =>
      timingWith({
        gridMinutes: 60,
        broadcastDay: { ...base.timing.broadcastDay, start: "06:30" },
      }),
    );
    rejects(() =>
      checkBroadcastDay({ ...base.timing.broadcastDay, utcOffsetMinutes: 7 }),
    );
    rejects(() =>
      checkBroadcastDay({ ...base.timing.broadcastDay, utcOffsetMinutes: 855 }),
    );
    rejects(() =>
      checkBroadcastDay({ ...base.timing.broadcastDay, start: "06:10" }),
    );
  });

  it("fillerIsChecked", () => {
    rejects(() => checkFiller(filler("betweenEveryN", null, Src.library(id))));
    rejects(() => checkFiller(filler("betweenEveryN", 3, null)));
    rejects(() => checkFiller(filler("padToGrid", null, null)));
    rejects(() => checkFiller(filler("none", 0, null)));
    rejects(() => checkFiller(filler("none", 1001, null)));
    rejects(() => checkFiller(filler("none", null, Src.genre("x"))));
    rejects(() => checkFiller(filler("none", null, Src.yearRange(1, 2))));
    rejects(() => checkFiller(filler("none", null, Src.series(id))));
  });

  it("theWriterOnlyEverSeesRulesThatPassed", () => {
    // Anything that can be built can be written and read back.
    const rules = copyRules(base, {
      filler: filler("none", 5, Src.tag("x")),
      name: "\u{1F600}",
    });
    expect(readOk(writeRules(rules))).toEqual(rules);
  });
});
