// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  Src,
  capsOf,
  filtersOf,
  orderingOf,
  rules,
  timingOf,
} from "../../testing/snapshots";
import { matchesStudiosByFold2 } from "../../rules/types";
import { schedulerSettingsFromRules } from "../schedulerSettingsFromRules";

// Ported from SchedulerSettingsFromRulesTest.kt. The Kotlin `rules.toSchedulerSettings()` is
// `schedulerSettingsFromRules(rules)`; `rules.copy(...)` is a spread.

const base = rules([Src.genre("Comedy")]);

describe("SchedulerSettingsFromRules", () => {
  it("defaultsAreTheRulesFormatDefaults", () => {
    const timing = timingOf(-300, null);
    const s = schedulerSettingsFromRules({ ...base, seed: 7n, timing });
    expect(s.orderingMode).toBe("shuffle");
    expect(s.seed).toBe(7n);
    expect(s.blockLength).toBe(1);
    expect(s.alignToGrid).toBe(true);
    expect(s.gridMinutes).toBe(30);
    expect(s.epochHours).toBe(24);
    expect(s.utcOffsetMinutes).toBe(-300);
    expect(s.startMinuteOfDay).toBe(360);
    expect(s.graceHours).toBe(6);
    expect(s.minRuntimeMs).toBe(60_000n);
  });

  it("everyFieldIsCarried", () => {
    const timing = timingOf(345, "18:00", {
      blockLength: 3,
      alignToGrid: false,
      epochHours: 12,
      graceHours: 2,
      gridMinutes: 60,
      minRuntimeSeconds: 90,
    });
    const s = schedulerSettingsFromRules({
      ...base,
      ordering: orderingOf("randomInOrder"),
      timing,
    });
    expect(s.orderingMode).toBe("randomInOrder");
    expect(s.blockLength).toBe(3);
    expect(s.alignToGrid).toBe(false);
    expect(s.gridMinutes).toBe(60);
    expect(s.epochHours).toBe(12);
    expect(s.utcOffsetMinutes).toBe(345);
    expect(s.startMinuteOfDay).toBe(1080);
    expect(s.graceHours).toBe(2);
    expect(s.minRuntimeMs).toBe(90_000n);
  });

  it("startWithMinutesIsParsed", () => {
    const timing = timingOf(0, "05:30");
    expect(
      schedulerSettingsFromRules({ ...base, timing }).startMinuteOfDay,
    ).toBe(330);
  });

  const v2 = { ...base, formatVersion: 2 };

  it("rotationGivesCapsWithDefaults3And1", () => {
    const s = schedulerSettingsFromRules({
      ...v2,
      ordering: orderingOf("rotation"),
    });
    expect(s.orderingMode).toBe("rotation");
    expect(s.caps).toEqual({ series: 3, film: 1 });
    const given = schedulerSettingsFromRules({
      ...v2,
      ordering: orderingOf("rotation", capsOf(5, null)),
    });
    expect(given.caps).toEqual({ series: 5, film: 1 });
  });

  it("inOrderGivesNoCaps", () => {
    const s = schedulerSettingsFromRules({
      ...v2,
      ordering: orderingOf("inOrder", capsOf(4, 2)),
    });
    expect(s.orderingMode).toBe("inOrder");
    expect(s.caps).toBeNull();
  });

  it("shuffleWithoutCapsGivesNoneAndWithCapsGivesThem", () => {
    expect(
      schedulerSettingsFromRules({ ...v2, ordering: orderingOf("shuffle") })
        .caps,
    ).toBeNull();
    const capped = schedulerSettingsFromRules({
      ...v2,
      ordering: orderingOf("shuffle", capsOf(2, 2)),
    });
    expect(capped.caps).toEqual({ series: 2, film: 2 });
  });

  const noWindows = {
    minMs: null,
    maxMs: null,
    episodeMinMs: null,
    episodeMaxMs: null,
    movieMinMs: null,
    movieMaxMs: null,
  };

  it("aRuntimeFilterBecomesMilliseconds", () => {
    const both = schedulerSettingsFromRules({
      ...v2,
      filters: filtersOf({ minRuntimeMinutes: 30, maxRuntimeMinutes: 120 }),
    });
    expect(both.runtimeFilter).toEqual({
      ...noWindows,
      minMs: 1_800_000n,
      maxMs: 7_200_000n,
    });
    const minOnly = schedulerSettingsFromRules({
      ...v2,
      filters: filtersOf({ minRuntimeMinutes: 45 }),
    });
    expect(minOnly.runtimeFilter).toEqual({ ...noWindows, minMs: 2_700_000n });
    const genresOnly = { ...v2, filters: filtersOf({ genres: ["Comedy"] }) };
    expect(schedulerSettingsFromRules(genresOnly).runtimeFilter).toBeNull();
  });

  it("perKindWindowsBecomeMilliseconds", () => {
    const perKind = filtersOf({
      minRuntimeMinutes: 20,
      maxRuntimeMinutes: 180,
      episodeMinRuntimeMinutes: 5,
      episodeMaxRuntimeMinutes: 30,
      movieMinRuntimeMinutes: 80,
    });
    const s = schedulerSettingsFromRules({
      ...v2,
      formatVersion: 3,
      filters: perKind,
    });
    expect(s.runtimeFilter).toEqual({
      minMs: 1_200_000n,
      maxMs: 10_800_000n,
      episodeMinMs: 300_000n,
      episodeMaxMs: 1_800_000n,
      movieMinMs: 4_800_000n,
      movieMaxMs: null,
    });
    const episodeOnly = filtersOf({ episodeMaxRuntimeMinutes: 30 });
    expect(
      schedulerSettingsFromRules({
        ...v2,
        formatVersion: 3,
        filters: episodeOnly,
      }).runtimeFilter,
    ).toEqual({ ...noWindows, episodeMaxMs: 1_800_000n });
    const themeOnly = filtersOf({ tags: ["Tag A"] });
    expect(
      schedulerSettingsFromRules({
        ...v2,
        formatVersion: 3,
        filters: themeOnly,
      }).runtimeFilter,
    ).toBeNull();
  });

  it("v1RulesGiveV1Settings", () => {
    const s = schedulerSettingsFromRules(base);
    expect(s.caps).toBeNull();
    expect(s.runtimeFilter).toBeNull();
  });

  it("aVersion2FileWithNoV2FeatureStillGivesSettings", () => {
    expect(
      schedulerSettingsFromRules({ ...base, formatVersion: 2 }).orderingMode,
    ).toBe("shuffle");
  });

  it("aCuratedChannelHasSettingsWithTheTunablesInMilliseconds", () => {
    const curated = {
      ...base,
      formatVersion: 3,
      ordering: orderingOf("curated"),
    };
    const defaults = schedulerSettingsFromRules(curated);
    expect(defaults.orderingMode).toBe("curated");
    expect(defaults.curated?.repeatGapMs).toBe(10_800_000n);
    expect(defaults.curated?.pairUpToMs).toBe(2_100_000n);
    const tuned = schedulerSettingsFromRules({
      ...curated,
      ordering: orderingOf("curated", null, {
        repeatGapMinutes: 90,
        pairUpToMinutes: 50,
      }),
    });
    expect(tuned.curated?.repeatGapMs).toBe(5_400_000n);
    expect(tuned.curated?.pairUpToMs).toBe(3_000_000n);
  });

  it("otherOrdersHaveNoTunables", () => {
    expect(schedulerSettingsFromRules(base).curated).toBeNull();
  });

  // Version 5 (the spread day end) is the boundary switch: 5 spreads the day's leftover time, 1 to 4 gather it.
  it("version5MapsToSpreadAndOlderToGather", () => {
    expect(
      schedulerSettingsFromRules({ ...base, formatVersion: 5 }).leftover,
    ).toBe("Spread");
    for (const version of [1, 2, 3, 4]) {
      expect(
        schedulerSettingsFromRules({ ...base, formatVersion: version })
          .leftover,
      ).toBe("Gather");
    }
    // A version 4 studio file matches under studio fold 2 and still gathers.
    const studio = rules([Src.studio("Studio A")], { formatVersion: 4 });
    expect(matchesStudiosByFold2(studio)).toBe(true);
    expect(schedulerSettingsFromRules(studio).leftover).toBe("Gather");
    const spread = schedulerSettingsFromRules({ ...studio, formatVersion: 5 });
    expect(spread.leftover).toBe("Spread");
    // Nothing else moves.
    expect(spread).toEqual({
      ...schedulerSettingsFromRules(studio),
      leftover: "Spread",
    });
  });
});
