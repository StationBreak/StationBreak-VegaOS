import {
  decodeHours,
  effectiveLock,
  encodeHours,
  isHoursPeriod,
  levelAt,
  periodAt,
  type AudienceLevel,
  type HoursPeriod,
  type HoursSchedule,
} from "../hours";
import type { KidsCap, KidsLockState } from "../kidsLockState";

// Reference HoursScheduleTest, HoursCodecTest and HoursOfOperationTest, over local wall-clock values. Days are ISO: 1 Monday to 7 Sunday.

const p = (
  day: number,
  startMinute: number,
  endMinute: number,
  level: AudienceLevel,
): HoursPeriod => ({ day, startMinute, endMinute, level });
const SAT = 6;
const SUN = 7;

describe("levelAt", () => {
  it("an empty schedule sets nothing", () => {
    expect(levelAt([], 1, 0)).toBeNull();
  });

  it("covers its start up to but not including its end, and may end at midnight", () => {
    const s = [p(1, 60, 120, "kids"), p(2, 1380, 1440, "teen")];
    expect(levelAt(s, 1, 59)).toBeNull();
    expect(levelAt(s, 1, 60)).toBe("kids");
    expect(levelAt(s, 1, 119)).toBe("kids");
    expect(levelAt(s, 1, 120)).toBeNull();
    expect(levelAt(s, 2, 1439)).toBe("teen");
    expect(levelAt(s, 3, 0)).toBeNull();
  });

  it("an overnight period runs into the next day, across the week's end, and belongs to the day it starts on", () => {
    const s = [p(SUN, 22 * 60, 6 * 60, "kids")];
    expect(levelAt(s, SUN, 22 * 60)).toBe("kids");
    expect(levelAt(s, 1, 5 * 60 + 59)).toBe("kids");
    expect(levelAt(s, 1, 6 * 60)).toBeNull();
    expect(levelAt(s, SUN, 6 * 60)).toBeNull();
    expect(levelAt(s, SAT, 23 * 60)).toBeNull();
  });

  it("overlapping periods resolve to the most restrictive", () => {
    const s = [
      p(1, 0, 600, "teen"),
      p(1, 300, 400, "family"),
      p(1, 350, 360, "offAir"),
      p(1, 340, 370, "kids"),
    ];
    expect(levelAt(s, 1, 100)).toBe("teen");
    expect(levelAt(s, 1, 310)).toBe("family");
    expect(levelAt(s, 1, 345)).toBe("kids");
    expect(levelAt(s, 1, 355)).toBe("offAir");
    expect(levelAt([p(1, 0, 600, "adult"), p(1, 0, 600, "teen")], 1, 5)).toBe(
      "teen",
    );
  });

  it("adjacent periods meet with no gap", () => {
    const s = [p(1, 0, 720, "kids"), p(1, 720, 1440, "teen")];
    expect(levelAt(s, 1, 719)).toBe("kids");
    expect(levelAt(s, 1, 720)).toBe("teen");
  });

  it("refuses an empty or out-of-range period", () => {
    expect(isHoursPeriod(p(1, 60, 120, "kids"))).toBe(true);
    for (const bad of [
      p(1, 60, 60, "kids"),
      p(0, 0, 60, "kids"),
      p(8, 0, 60, "kids"),
      p(1, 1440, 60, "kids"),
      p(1, 0, 1441, "kids"),
      p(1, -1, 60, "kids"),
      p(1.5, 0, 60, "kids"),
      p(1, 0, 60, "toddler" as AudienceLevel),
      null,
      "x",
    ]) {
      expect(isHoursPeriod(bad)).toBe(false);
    }
  });
});

describe("periodAt (the device clock, local time, the Pro gate)", () => {
  // Built from local fields, so the test holds in any zone the machine is in.
  const local = (y: number, mo: number, d: number, h: number, mi: number) =>
    new Date(y, mo - 1, d, h, mi).getTime();
  const sat22to6 = [p(SAT, 22 * 60, 6 * 60, "kids")];

  it("reads the local day and minute: Saturday 22:00 to Sunday 06:00", () => {
    // 2027-01-02 is a Saturday, 2027-01-03 a Sunday.
    expect(periodAt(sat22to6, local(2027, 1, 2, 21, 59), true)).toBeNull();
    expect(periodAt(sat22to6, local(2027, 1, 2, 22, 0), true)).toBe("kids");
    expect(periodAt(sat22to6, local(2027, 1, 3, 5, 59), true)).toBe("kids");
    expect(periodAt(sat22to6, local(2027, 1, 3, 6, 0), true)).toBeNull();
  });

  it("Sunday is day 7", () => {
    expect(
      periodAt([p(SUN, 0, 1440, "offAir")], local(2027, 1, 3, 12, 0), true),
    ).toBe("offAir");
  });

  it("with Pro off the schedule is inert; a time that is not a date is no hours", () => {
    expect(periodAt(sat22to6, local(2027, 1, 2, 23, 0), false)).toBeNull();
    expect(periodAt(sat22to6, Number.NaN, true)).toBeNull();
  });
});

describe("effectiveLock", () => {
  const lock = (
    enabled: boolean,
    cap: KidsCap,
    pinSet: boolean,
  ): KidsLockState => ({ enabled, cap, pinSet });

  it("with no period it is the lock itself", () => {
    const l = lock(true, "family", true);
    expect(effectiveLock(null, l)).toBe(l);
  });

  it("is the more restrictive of the period and the lock", () => {
    const on = (period: AudienceLevel, cap: KidsCap) =>
      effectiveLock(period, lock(true, cap, true));
    expect(on("kids", "teen")).toMatchObject({ enabled: true, cap: "kids" });
    expect(on("teen", "kids")).toMatchObject({ enabled: true, cap: "kids" });
    expect(on("adult", "teen")).toMatchObject({ enabled: true, cap: "teen" });
    expect(on("offAir", "teen")).toMatchObject({ enabled: true, offAir: true });
  });

  it("a period applies with the lock off and no PIN set", () => {
    expect(effectiveLock("kids", lock(false, "teen", false))).toMatchObject({
      enabled: true,
      cap: "kids",
    });
    expect(effectiveLock("adult", lock(false, "teen", false))).toMatchObject({
      enabled: false,
    });
  });

  it("the PIN overrides the period, even Off Air, while the lock stays off", () => {
    const off = lock(false, "kids", true);
    expect(effectiveLock("offAir", off)).toBe(off);
    expect(effectiveLock("kids", off)).toMatchObject({ enabled: false });
    // The lock coming back on (the idle fallback): the period applies again.
    expect(effectiveLock("offAir", lock(true, "kids", true))).toMatchObject({
      offAir: true,
    });
  });

  // DOCUMENTS CURRENT BEHAVIOUR, inherited from the reference (ADR-0033 decision 3): the PIN overrides the period. So with the lock off and no PIN a
  // period applies, but once a PIN is set (the Family Mode row offers "Set a PIN") the lock off + PIN set is grown-up access and the period no longer
  // applies. The reference closes this only by making EDITING the hours need a PIN first (`NoPin`), which is the editor's rule, not this module's.
  // MUST BE CLOSED before PRO_ENTITLED can be true: the editor must require a PIN, and a schedule must not outlive its PIN (the PIN reset).
  it("a period holds with no PIN set, and a PIN set afterwards with the lock off overrides it (as in the reference)", () => {
    expect(effectiveLock("offAir", lock(false, "kids", false))).toMatchObject({
      enabled: true,
      offAir: true,
    });
    expect(effectiveLock("offAir", lock(false, "kids", true))).toMatchObject({
      enabled: false,
    });
  });

  it("a damaged lock reads as on, and a damaged cap as the narrowest", () => {
    const damaged = {
      enabled: 0,
      cap: "x",
      pinSet: true,
    } as unknown as KidsLockState;
    expect(effectiveLock("teen", damaged)).toMatchObject({
      enabled: true,
      cap: "kids",
    });
  });
});

describe("the stored form", () => {
  const schedule: HoursSchedule = [
    p(SAT, 22 * 60, 6 * 60, "kids"),
    p(1, 0, 1440, "family"),
    p(2, 5, 10, "teen"),
    p(3, 5, 10, "adult"),
    p(4, 5, 10, "offAir"),
  ];

  it("round-trips", () => {
    expect(decodeHours(encodeHours(schedule))).toEqual(schedule);
    expect(decodeHours(encodeHours([]))).toEqual([]);
  });

  it("is the reference's format, pinned", () => {
    expect(encodeHours([schedule[1]])).toBe(
      '{"v":1,"periods":[{"d":1,"s":0,"e":1440,"l":"Family"}]}',
    );
    expect(encodeHours([schedule[4]])).toContain('"l":"OffAir"');
  });

  it("absent, corrupt, future and out-of-range input all read as no schedule", () => {
    for (const bad of [
      null,
      "",
      "not json",
      "{",
      "[]",
      "null",
      '{"v":2,"periods":[{"d":1,"s":0,"e":60,"l":"Kids"}]}',
      '{"v":0,"periods":[]}',
      '{"periods":[]}',
      '{"v":1}',
      '{"v":1,"periods":[{"d":8,"s":0,"e":60,"l":"Kids"}]}',
      '{"v":1,"periods":[{"d":1,"s":60,"e":60,"l":"Kids"}]}',
      '{"v":1,"periods":[{"d":1,"s":0,"e":99999,"l":"Kids"}]}',
      '{"v":1,"periods":[{"d":1,"s":0,"e":60,"l":"Toddler"}]}',
      '{"v":1,"periods":[{"d":"x","s":0,"e":60,"l":"Kids"}]}',
      '{"v":1,"periods":[{"d":1,"s":0,"e":60,"l":"Kids"},{"d":1}]}',
      '{"v":1,"periods":[null]}',
      JSON.stringify({
        v: 1,
        periods: Array.from({ length: 7 * 48 + 1 }, () => ({
          d: 1,
          s: 0,
          e: 60,
          l: "Kids",
        })),
      }),
    ]) {
      expect(decodeHours(bad)).toEqual([]);
    }
  });
});
