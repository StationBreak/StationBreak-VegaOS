// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { epochMs, isAirable } from "../../model/schedule";
import { loadVectorFile } from "../../testing/vectors";
import {
  MS_DAY,
  MS_HOUR,
  MS_MINUTE,
  testSettings,
} from "../../testing/schedulerSupport";
import { cutoff, epochNumber, epochStart, isGridMark } from "../epochs";

// Ported from EpochMathTest.kt. `n` and `epochStart(n)` against docs/rules-format.md ("Timing"), with cases worked by
// hand:
//
//   n             = floor((t + offsetMs - startMs) / epochMs)
//   epochStart(n) = n * epochMs + startMs - offsetMs

// UTC-5, day starts 06:00 local = 11:00Z. The epoch containing 1970-01-01T00:00Z began 1969-12-31T11:00Z.
const eastern = testSettings({ utcOffsetMinutes: -300, startMinuteOfDay: 360 });

// Nepal UTC+5:45, day starts 18:30 local = 12:45Z.
const nepal = testSettings({ utcOffsetMinutes: 345, startMinuteOfDay: 1110 });

interface Row {
  name: string;
  input: {
    t: string;
    utcOffsetMinutes: number;
    start: string;
    epochHours: number;
  };
  output: { n: string; epochStart: string };
}

describe("EpochMath", () => {
  it("cutoffIsStartMinusGrace", () => {
    const s = testSettings({
      utcOffsetMinutes: -300,
      startMinuteOfDay: 360,
      graceHours: 6,
    });
    for (const n of [-3n, 0n, 19_000n]) {
      expect(cutoff(s, n)).toBe(epochStart(s, n) - 6n * MS_HOUR);
    }
    const noGrace = testSettings({ graceHours: 0 });
    expect(cutoff(noGrace, 5n)).toBe(epochStart(noGrace, 5n));
  });

  it("isAirableIsInclusiveAtBothEnds", () => {
    const s = testSettings({ minRuntimeMs: 60_000n, epochHours: 24 });
    expect(isAirable(s, 60_000n, "Movie")).toBe(true);
    expect(isAirable(s, epochMs(s), "Movie")).toBe(true);
    expect(isAirable(s, 59_999n, "Movie")).toBe(false);
    expect(isAirable(s, epochMs(s) + 1n, "Movie")).toBe(false);
  });

  it("utcMinusFiveAtSixInTheMorning", () => {
    expect(epochNumber(eastern, 0n)).toBe(-1n);
    expect(epochStart(eastern, -1n)).toBe(-46_800_000n); // 1969-12-31T11:00Z
    expect(epochStart(eastern, 0n)).toBe(39_600_000n); // 1970-01-01T11:00Z
    expect(epochNumber(eastern, 39_600_000n)).toBe(0n);
    expect(epochNumber(eastern, 39_599_999n)).toBe(-1n);
    expect(epochNumber(eastern, 39_600_000n + MS_DAY - 1n)).toBe(0n);
    expect(epochNumber(eastern, 39_600_000n + MS_DAY)).toBe(1n);
  });

  it("utcMinusFiveAtAModernTime", () => {
    // 2023-11-14T22:13:20Z is 17:13:20 at UTC-5, 11h13m20s into the day that began 06:00 local = 11:00Z that day.
    const t = 1_700_000_000_000n;
    expect(epochNumber(eastern, t)).toBe(19_675n);
    expect(epochStart(eastern, 19_675n)).toBe(1_699_959_600_000n); // 2023-11-14T11:00:00Z
    expect(t - epochStart(eastern, 19_675n)).toBe(40_400_000n); // 11h13m20s
  });

  it("nepalAtHalfPastSixInTheEvening", () => {
    expect(epochNumber(nepal, 0n)).toBe(-1n);
    expect(epochStart(nepal, -1n)).toBe(-40_500_000n); // 1969-12-31T12:45Z
    expect(epochStart(nepal, 0n)).toBe(45_900_000n); // 1970-01-01T12:45Z
    expect(epochNumber(nepal, 45_900_000n)).toBe(0n);
    expect(epochNumber(nepal, 45_899_999n)).toBe(-1n);
  });

  it("timesBeforeNineteenSeventyRoundTowardNegativeInfinity", () => {
    const utc = testSettings({ startMinuteOfDay: 0 });
    expect(epochNumber(utc, -1n)).toBe(-1n);
    expect(epochNumber(utc, -MS_DAY)).toBe(-1n);
    expect(epochNumber(utc, -MS_DAY - 1n)).toBe(-2n);
    expect(epochNumber(utc, -1000n * MS_DAY)).toBe(-1000n);
    expect(epochStart(utc, -1000n)).toBe(-1000n * MS_DAY);
    // 1900-01-01T00:00Z is 25,567 days before the Unix epoch.
    expect(epochNumber(utc, -25_567n * MS_DAY)).toBe(-25_567n);
    expect(epochNumber(utc, -25_567n * MS_DAY - 1n)).toBe(-25_568n);
  });

  it("everyAllowedEpochLengthStartsAtMidnightUtcOnTheBoundary", () => {
    for (const hours of [1, 2, 3, 4, 6, 8, 12, 24]) {
      const s = testSettings({ epochHours: hours, startMinuteOfDay: 0 });
      const length = BigInt(hours) * MS_HOUR;
      const label = `${hours} h`;
      expect([label, epochStart(s, 0n)]).toEqual([label, 0n]);
      expect([label, epochStart(s, 1n)]).toEqual([label, length]);
      expect([label, epochStart(s, -1n)]).toEqual([label, -length]);
      expect([label, epochNumber(s, 0n)]).toEqual([label, 0n]);
      expect([label, epochNumber(s, length - 1n)]).toEqual([label, 0n]);
      expect([label, epochNumber(s, length)]).toEqual([label, 1n]);
      expect([label, epochNumber(s, -1n)]).toEqual([label, -1n]);
      expect([label, epochNumber(s, -length)]).toEqual([label, -1n]);
      expect([label, epochNumber(s, -length - 1n)]).toEqual([label, -2n]);
    }
  });

  it("theExtremeOffsetsAndStarts", () => {
    // +14:00 (840 min), start 00:00 -> the epoch with n = 0 started at 1969-12-31T10:00Z.
    const far = testSettings({ utcOffsetMinutes: 840, startMinuteOfDay: 0 });
    expect(epochStart(far, 0n)).toBe(-50_400_000n);
    expect(epochNumber(far, -50_400_000n)).toBe(0n);
    expect(epochNumber(far, -50_400_001n)).toBe(-1n);
    // -12:00 (-720 min), start 23:30 (1410): 23:30 local = 11:30Z next day.
    const west = testSettings({
      utcOffsetMinutes: -720,
      startMinuteOfDay: 1410,
    });
    expect(epochStart(west, 0n)).toBe(127_800_000n);
    expect(epochNumber(west, 127_800_000n)).toBe(0n);
    expect(epochNumber(west, 127_799_999n)).toBe(-1n);
  });

  it("aTimeExactlyOnABoundaryIsTheStartOfTheNextEpoch", () => {
    for (const s of [
      eastern,
      nepal,
      testSettings({ epochHours: 6, utcOffsetMinutes: 330, gridMinutes: 30 }),
    ]) {
      for (const n of [-3n, -1n, 0n, 1n, 20_000n]) {
        const start = epochStart(s, n);
        expect(epochNumber(s, start)).toBe(n);
        expect(epochNumber(s, start - 1n)).toBe(n - 1n);
        expect(epochNumber(s, start + epochMs(s) - 1n)).toBe(n);
      }
    }
  });

  it("nAndEpochStartAgreeForEveryConfiguration", () => {
    const times = [
      -3n * MS_DAY - 7n,
      -1n,
      0n,
      1n,
      1_700_000_000_000n,
      4_102_444_800_000n,
    ];
    for (const hours of [1, 2, 3, 4, 6, 8, 12, 24]) {
      for (const offset of [-720, -300, 0, 330, 345, 840]) {
        for (const start of [0, 330, 360, 1110, 1410].filter(
          (it) => it % 30 === 0,
        )) {
          const s = testSettings({
            epochHours: hours,
            utcOffsetMinutes: offset,
            startMinuteOfDay: start,
          });
          for (const t of times) {
            const n = epochNumber(s, t);
            const begin = epochStart(s, n);
            const where = `t=${t} in epoch ${n} of ${hours} h at ${offset}/${start}`;
            expect([where, begin <= t && t < begin + epochMs(s)]).toEqual([
              where,
              true,
            ]);
          }
        }
      }
    }
  });

  it("theIndependentReferenceAgrees", () => {
    // epoch-math.json: cases computed by an independent Python reference from the format text.
    const rows = loadVectorFile<{ vectors: Row[] }>("epoch-math.json").vectors;
    expect(rows.length).toBeGreaterThanOrEqual(100);
    for (const row of rows) {
      const [hours, minutes] = row.input.start.split(":").map(Number);
      const s = testSettings({
        utcOffsetMinutes: row.input.utcOffsetMinutes,
        startMinuteOfDay: hours * 60 + minutes,
        epochHours: row.input.epochHours,
      });
      const t = BigInt(row.input.t);
      const n = epochNumber(s, t);
      expect([`n: ${row.name}`, n.toString()]).toEqual([
        `n: ${row.name}`,
        row.output.n,
      ]);
      expect([`epochStart: ${row.name}`, epochStart(s, n).toString()]).toEqual([
        `epochStart: ${row.name}`,
        row.output.epochStart,
      ]);
    }
  });

  it("theGridMarkIsOnTheChannelsOwnClock", () => {
    // Nepal is UTC+5:45, so a local :00 or :30 is a quarter to or a quarter past the hour in UTC.
    const s = testSettings({
      utcOffsetMinutes: 345,
      startMinuteOfDay: 1110,
      gridMinutes: 30,
    });
    expect(isGridMark(s, 45_900_000n)).toBe(true); // 12:45Z = 18:30 Nepal
    expect(isGridMark(s, 47_700_000n)).toBe(true); // 13:15Z = 19:00 Nepal
    expect(isGridMark(s, 45_000_000n)).toBe(false); // 12:30Z = 18:15 Nepal
    expect(isGridMark(s, 45_900_001n)).toBe(false);
    expect(isGridMark(s, -40_500_000n)).toBe(true); // before 1970: floorMod, not remainder
    expect(isGridMark(s, -40_500_001n)).toBe(false);
  });

  it("theGridMarkHonoursEachGridSize", () => {
    // India UTC+5:30 on a 60-minute grid: marks at :30Z. On a 15-minute grid: every quarter hour.
    const hourly = testSettings({
      utcOffsetMinutes: 330,
      startMinuteOfDay: 360,
      gridMinutes: 60,
    });
    expect(isGridMark(hourly, 30n * MS_MINUTE)).toBe(true);
    expect(isGridMark(hourly, 0n)).toBe(false);
    expect(isGridMark(hourly, 90n * MS_MINUTE - 1n)).toBe(false);
    const quarter = testSettings({
      utcOffsetMinutes: 345,
      startMinuteOfDay: 360,
      gridMinutes: 15,
    });
    expect(isGridMark(quarter, 15n * MS_MINUTE)).toBe(true);
    expect(isGridMark(quarter, 0n)).toBe(true);
    expect(isGridMark(quarter, 14n * MS_MINUTE)).toBe(false);
  });

  it("everyEpochStartIsAGridMark", () => {
    for (const grid of [15, 30, 60]) {
      for (const offset of [-720, -300, 330, 345, 840]) {
        for (const hours of [1, 2, 3, 4, 6, 8, 12, 24]) {
          const s = testSettings({
            gridMinutes: grid,
            utcOffsetMinutes: offset,
            epochHours: hours,
            startMinuteOfDay: 360,
          });
          for (const n of [-1000n, -1n, 0n, 1n, 9999n]) {
            const where = `grid ${grid} offset ${offset} epoch ${hours} h n ${n}`;
            expect([where, isGridMark(s, epochStart(s, n))]).toEqual([
              where,
              true,
            ]);
          }
        }
      }
    }
  });
});
