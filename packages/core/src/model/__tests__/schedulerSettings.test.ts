// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { ORDERING_MODES, type OrderingMode } from "../../rules/vocabulary";
import {
  MAX_EPOCH_MS,
  MAX_GRACE_MS,
  checkCaps,
  checkCuratedTuning,
  checkSchedulerSettings,
  epochMs,
  graceMs,
  gridMs,
  isAirable,
  offsetMs,
  startMs,
  type Caps,
  type CuratedTuning,
  type SchedulerSettings,
} from "../schedule";
import { ModelError, checkRuntimeFilter, type RuntimeFilter } from "../types";

// Ported from SchedulerSettingsTest.kt. The settings type has no defaults (they live in core:rules only, so the two
// cannot drift) and validates itself when it is built: here `settings(...)` runs `checkSchedulerSettings`, and the
// parts that Kotlin builds with their own `init` (`Caps`, `CuratedTuning`, `RuntimeFilter`) run their own check.

const tuning: CuratedTuning = {
  repeatGapMs: 10_800_000n,
  pairUpToMs: 2_100_000n,
};

function caps(series: number, film: number): Caps {
  const built = { series, film };
  checkCaps(built);
  return built;
}

function filter(o: Partial<RuntimeFilter>): RuntimeFilter {
  const built: RuntimeFilter = {
    minMs: null,
    maxMs: null,
    episodeMinMs: null,
    episodeMaxMs: null,
    movieMinMs: null,
    movieMaxMs: null,
    ...o,
  };
  checkRuntimeFilter(built);
  return built;
}

function curatedTuning(repeatGapMs: bigint, pairUpToMs: bigint): CuratedTuning {
  const built = { repeatGapMs, pairUpToMs };
  checkCuratedTuning(built);
  return built;
}

function settings(
  o: {
    orderingMode?: OrderingMode;
    seed?: bigint;
    blockLength?: number;
    alignToGrid?: boolean;
    gridMinutes?: number;
    epochHours?: number;
    utcOffsetMinutes?: number;
    startMinuteOfDay?: number;
    graceHours?: number;
    minRuntimeMs?: bigint;
    caps?: Caps | null;
    runtimeFilter?: RuntimeFilter | null;
    curated?: CuratedTuning | null;
  } = {},
): SchedulerSettings {
  const orderingMode = o.orderingMode ?? "shuffle";
  const built: SchedulerSettings = {
    orderingMode,
    seed: o.seed ?? 1n,
    blockLength: o.blockLength ?? 1,
    alignToGrid: o.alignToGrid ?? true,
    gridMinutes: o.gridMinutes ?? 30,
    epochHours: o.epochHours ?? 24,
    utcOffsetMinutes: o.utcOffsetMinutes ?? 0,
    startMinuteOfDay: o.startMinuteOfDay ?? 360,
    graceHours: o.graceHours ?? 6,
    minRuntimeMs: o.minRuntimeMs ?? 60_000n,
    caps: o.caps ?? null,
    runtimeFilter: o.runtimeFilter ?? null,
    leftover: "Gather",
    curatedPolicy: "PerDay",
    curated:
      o.curated !== undefined
        ? o.curated
        : orderingMode === "curated"
          ? tuning
          : null,
  };
  checkSchedulerSettings(built);
  return built;
}

function rejects(build: () => unknown): void {
  expect(build).toThrow(ModelError);
}

const min = 60_000n;

describe("SchedulerSettings", () => {
  it("theCuratedTuningIsRequiredExactlyWithTheCuratedOrder", () => {
    settings({ orderingMode: "curated" });
    rejects(() => settings({ orderingMode: "curated", curated: null }));
    for (const mode of ORDERING_MODES.filter((it) => it !== "curated")) {
      const c = mode === "rotation" ? caps(3, 1) : null;
      settings({ orderingMode: mode, caps: c, curated: null });
      rejects(() => settings({ orderingMode: mode, caps: c, curated: tuning }));
    }
  });

  it("theCuratedTuningHasItsRanges", () => {
    curatedTuning(0n, 60_000n);
    curatedTuning(86_400_000n, 86_400_000n);
    rejects(() => curatedTuning(-1n, 60_000n));
    rejects(() => curatedTuning(86_400_001n, 60_000n));
    rejects(() => curatedTuning(0n, 59_999n));
    rejects(() => curatedTuning(0n, 86_400_001n));
  });

  it("aValidSettingExposesItsMillisecondForms", () => {
    const s = settings({
      gridMinutes: 15,
      epochHours: 6,
      utcOffsetMinutes: 345,
      startMinuteOfDay: 1110,
      graceHours: 2,
    });
    expect(gridMs(s)).toBe(15n * 60_000n);
    expect(epochMs(s)).toBe(6n * 3_600_000n);
    expect(offsetMs(s)).toBe(345n * 60_000n);
    expect(startMs(s)).toBe(1110n * 60_000n);
    expect(graceMs(s)).toBe(2n * 3_600_000n);
  });

  it("theGridIsFifteenThirtyOrSixty", () => {
    for (const g of [15, 30, 60]) settings({ gridMinutes: g });
    for (const g of [0, 1, 5, 10, 20, 45, 90, -30]) {
      rejects(() => settings({ gridMinutes: g }));
    }
  });

  it("theStartIsOnTheGrid", () => {
    settings({ gridMinutes: 60, startMinuteOfDay: 360 });
    settings({ gridMinutes: 30, startMinuteOfDay: 390 });
    settings({ gridMinutes: 15, startMinuteOfDay: 405 });
    rejects(() => settings({ gridMinutes: 60, startMinuteOfDay: 390 }));
    rejects(() => settings({ gridMinutes: 30, startMinuteOfDay: 375 }));
    rejects(() => settings({ gridMinutes: 15, startMinuteOfDay: 370 }));
  });

  it("theStartIsInsideTheDay", () => {
    settings({ startMinuteOfDay: 0 });
    settings({ startMinuteOfDay: 1410 });
    rejects(() => settings({ startMinuteOfDay: -30 }));
    rejects(() => settings({ startMinuteOfDay: 1440 }));
  });

  it("epochHoursMustDivideTwentyFour", () => {
    for (const h of [1, 2, 3, 4, 6, 8, 12, 24]) settings({ epochHours: h });
    for (const h of [0, 5, 7, 9, 10, 18, 25, 48, -1]) {
      rejects(() => settings({ epochHours: h }));
    }
  });

  it("theOffsetIsInRangeAndAMultipleOfFifteen", () => {
    for (const o of [-720, -300, 0, 330, 345, 840])
      settings({ utcOffsetMinutes: o });
    for (const o of [-735, -721, 841, 855, 7, 10, 346]) {
      rejects(() => settings({ utcOffsetMinutes: o }));
    }
  });

  it("graceIsZeroToFortyEightHours", () => {
    for (const g of [0, 6, 48]) settings({ graceHours: g });
    for (const g of [-1, 49, 1000]) rejects(() => settings({ graceHours: g }));
  });

  it("theMinimumRuntimeIsOneSecondToOneHour", () => {
    for (const ms of [1_000n, 60_000n, 3_600_000n]) {
      expect(settings({ minRuntimeMs: ms }).minRuntimeMs).toBe(ms);
    }
    for (const ms of [
      -9_223_372_036_854_775_808n,
      -1n,
      0n,
      999n,
      3_600_001n,
      9_223_372_036_854_775_807n,
    ]) {
      rejects(() => settings({ minRuntimeMs: ms }));
    }
  });

  it("aBlockIsOneToOneHundredItems", () => {
    for (const b of [1, 2, 100]) settings({ blockLength: b });
    for (const b of [0, -1, 101]) rejects(() => settings({ blockLength: b }));
  });

  it("theTypeHasNoDefaults", () => {
    // Every field is required: the only way to build one is to name all fourteen.
    expect(settings()).toEqual({
      orderingMode: "shuffle",
      seed: 1n,
      blockLength: 1,
      alignToGrid: true,
      gridMinutes: 30,
      epochHours: 24,
      utcOffsetMinutes: 0,
      startMinuteOfDay: 360,
      graceHours: 6,
      minRuntimeMs: 60_000n,
      caps: null,
      runtimeFilter: null,
      leftover: "Gather",
      curatedPolicy: "PerDay",
      curated: null,
    });
  });

  it("theFormatLimitsAreTheLargestValuesTheTypeAccepts", () => {
    // The history retention is checked against these (spec 09, Vimes L4), so they must be the real limits.
    expect(MAX_EPOCH_MS).toBe(24n * 3_600_000n);
    expect(MAX_GRACE_MS).toBe(48n * 3_600_000n);
    const largest = settings({ epochHours: 24, graceHours: 48 });
    expect(epochMs(largest)).toBe(MAX_EPOCH_MS);
    expect(graceMs(largest)).toBe(MAX_GRACE_MS);
    rejects(() => settings({ graceHours: 49 }));
  });

  it("capsRangeIs1To10", () => {
    for (const n of [1, 3, 10]) caps(n, n);
    for (const n of [0, -1, 11]) {
      rejects(() => settings({ caps: caps(n, 1) }));
      rejects(() => settings({ caps: caps(1, n) }));
    }
  });

  it("aRuntimeFilterNeedsABound", () => {
    rejects(() => settings({ runtimeFilter: filter({}) }));
    filter({ minMs: 1n });
    filter({ maxMs: 1n });
  });

  it("aRuntimeFilterRejectsMinAboveMax", () => {
    filter({ minMs: 5n, maxMs: 5n });
    rejects(() => filter({ minMs: 6n, maxMs: 5n }));
    rejects(() => filter({ minMs: 0n }));
    rejects(() => filter({ maxMs: 0n }));
  });

  it("isAirableAppliesTheRuntimeFilter", () => {
    const s = settings({
      runtimeFilter: filter({ minMs: 30n * min, maxMs: 60n * min }),
    });
    expect(isAirable(s, 30n * min - 1n, "Movie")).toBe(false);
    expect(isAirable(s, 30n * min, "Movie")).toBe(true);
    expect(isAirable(s, 60n * min, "Movie")).toBe(true);
    expect(isAirable(s, 60n * min + 1n, "Movie")).toBe(false);
    const low = settings({
      minRuntimeMs: 120_000n,
      runtimeFilter: filter({ maxMs: 60n * min }),
    });
    expect(isAirable(low, 119_999n, "Movie")).toBe(false);
    expect(isAirable(low, 120_000n, "Movie")).toBe(true);
  });

  it("noFilterLeavesIsAirableAsBefore", () => {
    const s = settings();
    expect(isAirable(s, 59_999n, "Movie")).toBe(false);
    expect(isAirable(s, 60_000n, "Movie")).toBe(true);
    expect(isAirable(s, epochMs(s), "Movie")).toBe(true);
    expect(isAirable(s, epochMs(s) + 1n, "Movie")).toBe(false);
  });

  it("rotationNeedsCaps", () => {
    rejects(() => settings({ orderingMode: "rotation", caps: null }));
    settings({ orderingMode: "rotation", caps: caps(3, 1) });
  });

  it("capsNeedA24HourEpoch", () => {
    const c = caps(3, 1);
    rejects(() => settings({ epochHours: 12, caps: c }));
    settings({ epochHours: 24, caps: c });
    settings({ orderingMode: "chronological", epochHours: 12, caps: null });
  });

  it("anEpisodeWindowDoesNotTouchFilms", () => {
    const s = settings({ runtimeFilter: filter({ episodeMaxMs: 30n * min }) });
    expect(isAirable(s, 30n * min, "Episode")).toBe(true);
    expect(isAirable(s, 30n * min + 1n, "Episode")).toBe(false);
    expect(isAirable(s, 120n * min, "Movie")).toBe(true);
    const films = settings({
      runtimeFilter: filter({ movieMinMs: 80n * min, movieMaxMs: 150n * min }),
    });
    expect(isAirable(films, 10n * min, "Episode")).toBe(true);
    expect(isAirable(films, 79n * min, "Movie")).toBe(false);
    expect(isAirable(films, 80n * min, "Movie")).toBe(true);
    expect(isAirable(films, 151n * min, "Movie")).toBe(false);
  });

  it("theGeneralWindowAndTheKindWindowBothApply", () => {
    const f = filter({
      maxMs: 180n * min,
      episodeMaxMs: 30n * min,
      movieMinMs: 80n * min,
    });
    const s = settings({ runtimeFilter: f });
    expect(isAirable(s, 30n * min, "Episode")).toBe(true);
    expect(isAirable(s, 31n * min, "Episode")).toBe(false);
    expect(isAirable(s, 79n * min, "Movie")).toBe(false);
    expect(isAirable(s, 180n * min, "Movie")).toBe(true);
    expect(isAirable(s, 181n * min, "Movie")).toBe(false);
  });

  it("aKindWindowIsValidatedLikeTheGeneralOne", () => {
    rejects(() => filter({}));
    rejects(() => filter({ episodeMinMs: 6n, episodeMaxMs: 5n }));
    rejects(() => filter({ movieMinMs: 0n }));
    rejects(() => filter({ movieMaxMs: 0n }));
    filter({ movieMaxMs: 1n });
  });
});
