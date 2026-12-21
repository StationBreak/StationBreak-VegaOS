import { runEngine } from "../runEngine";
import { currentDays, daysStale } from "./liveDays";
import { onAirAt } from "../live/onAir";
import { channelNumber } from "@stationbreak/core/src/engine/lineup/lineup";

const HOUR = 3_600_000;
const nowMs = Date.UTC(2026, 10, 12, 20, 0, 0);
const run = runEngine({
  librarySize: 400,
  nowMs: BigInt(nowMs),
  offsetMinutes: 0,
  clock: () => 0,
});
const live = run.days.filter((d) => d.hidden === null);

describe("daysStale", () => {
  it("is false inside the planned day and true once any channel's day is over", () => {
    expect(live.length).toBeGreaterThan(0);
    expect(daysStale(run.days, nowMs)).toBe(false);
    const end = Number(
      live.reduce((m, d) => (d.day.endMs > m ? d.day.endMs : m), 0n),
    );
    expect(daysStale(run.days, end - 1)).toBe(false);
    expect(daysStale(run.days, end + 1)).toBe(true);
    expect(daysStale(run.days, nowMs - 48 * HOUR)).toBe(true);
  });

  it("ignores channels with no content", () => {
    expect(daysStale([], nowMs + 1000 * HOUR)).toBe(false);
  });
});

describe("currentDays", () => {
  it("keeps the same days while they hold the moment, and builds nothing", () => {
    const daysAt = jest.fn(run.daysAt);
    expect(currentDays(run.days, daysAt, nowMs)).toBe(run.days);
    expect(daysAt).not.toHaveBeenCalled();
  });

  it("builds the days for a moment past the planned day, so channels are on air again", () => {
    const later = nowMs + 30 * HOUR;
    expect(
      onAirAt(run.days, channelNumber(live[0].channel) ?? 0, later)?.kind,
    ).toBe("offAir");
    const fresh = currentDays(run.days, run.daysAt, later);
    expect(fresh).not.toBe(run.days);
    expect(daysStale(fresh, later)).toBe(false);
    const first = fresh.find((d) => d.hidden === null);
    const air = onAirAt(
      fresh,
      channelNumber(first?.channel ?? live[0].channel) ?? 0,
      later,
    );
    expect(air).not.toBeNull();
    expect(air?.kind).not.toBe("offAir");
  });

  it("keeps the old days when the build throws or gives nothing", () => {
    const later = nowMs + 30 * HOUR;
    expect(
      currentDays(
        run.days,
        () => {
          throw new Error("boom");
        },
        later,
      ),
    ).toBe(run.days);
    expect(currentDays(run.days, () => [], later)).toBe(run.days);
  });

  // #218: a broken series (a TypeError from the kid-bump list) is a refusal to build, never a kids day: the old days stay.
  it("keeps the old days when the build throws a TypeError", () => {
    expect(
      currentDays(
        run.days,
        () => {
          throw new TypeError("A series' providerIds must be a Map");
        },
        nowMs + 30 * HOUR,
      ),
    ).toBe(run.days);
  });
});
