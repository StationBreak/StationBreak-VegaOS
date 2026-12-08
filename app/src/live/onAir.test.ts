import {
  afterBlock,
  firstChannel,
  flipOrder,
  msUntilBlockEnd,
  onAirAt,
  stepChannel,
} from "./onAir";
import { DAY_LENGTH, DAY_START, dayOf, FULL, MIN } from "./liveFixtures";

const at = (min: number) => DAY_START + min * MIN;

describe("onAirAt", () => {
  const days = [dayOf(5, FULL), dayOf(7, FULL, "NoMatches")];

  it("gives the programme, its block and the offset into the media", () => {
    expect(onAirAt(days, 5, at(10))).toEqual({
      kind: "program",
      channel: 5,
      channelId: "ch-5",
      name: "Channel 5",
      itemId: "a",
      blockStartMs: at(0),
      blockEndMs: at(60),
      offsetMs: 5 * MIN + 10 * MIN,
    });
  });

  it("starts at the media's own offset on the first millisecond of a block", () => {
    const air = onAirAt(days, 5, at(0));
    expect(air).toMatchObject({ kind: "program", offsetMs: 5 * MIN });
  });

  it("gives an edge to the later block, and the last millisecond to the earlier", () => {
    expect(onAirAt(days, 5, at(60))).toMatchObject({
      kind: "slate",
      blockStartMs: at(60),
      blockEndMs: at(90),
    });
    expect(onAirAt(days, 5, at(60) - 1)).toMatchObject({
      kind: "program",
      itemId: "a",
      offsetMs: 5 * MIN + 60 * MIN - 1,
    });
    expect(onAirAt(days, 5, at(90))).toMatchObject({
      kind: "program",
      itemId: "b",
      offsetMs: 0,
    });
  });

  it("is off air outside the day, at both day edges", () => {
    expect(onAirAt(days, 5, DAY_START + DAY_LENGTH - 1)).toMatchObject({
      kind: "program",
      itemId: "b",
    });
    expect(onAirAt(days, 5, DAY_START + DAY_LENGTH)).toEqual({
      kind: "offAir",
      channel: 5,
      channelId: "ch-5",
      name: "Channel 5",
      reason: "dayOver",
    });
    expect(onAirAt(days, 5, DAY_START - 1)).toMatchObject({
      kind: "offAir",
      reason: "dayNotStarted",
    });
  });

  it("says an empty channel is off air, and an unknown one is null", () => {
    expect(onAirAt(days, 7, at(10))).toMatchObject({
      kind: "offAir",
      reason: "empty",
    });
    expect(onAirAt(days, 99, at(10))).toBeNull();
  });
});

describe("the end of a block", () => {
  const days = [dayOf(5, FULL)];

  it("says how long is left", () => {
    const air = onAirAt(days, 5, at(10));
    if (air === null || air.kind !== "program") throw new Error("setup");
    expect(msUntilBlockEnd(air, at(10))).toBe(50 * MIN);
    expect(msUntilBlockEnd(air, at(61))).toBe(0);
  });

  it("has no end when off air", () => {
    const air = onAirAt(days, 5, DAY_START + DAY_LENGTH);
    expect(air === null ? null : msUntilBlockEnd(air, 0)).toBeNull();
  });

  it("advances to the next block, then the one after", () => {
    const first = onAirAt(days, 5, at(10));
    if (first === null) throw new Error("setup");
    const second = afterBlock(days, first, at(60));
    expect(second).toMatchObject({ kind: "slate", blockStartMs: at(60) });
    const third = second === null ? null : afterBlock(days, second, at(90));
    expect(third).toMatchObject({ kind: "program", itemId: "b" });
  });

  it("still advances when the timer fired a little early", () => {
    const first = onAirAt(days, 5, at(10));
    if (first === null) throw new Error("setup");
    expect(afterBlock(days, first, at(60) - 20)).toMatchObject({
      kind: "slate",
    });
  });

  it("runs out of schedule at the day's end", () => {
    const last = onAirAt(days, 5, at(100));
    if (last === null) throw new Error("setup");
    expect(afterBlock(days, last, DAY_START + DAY_LENGTH)).toMatchObject({
      kind: "offAir",
      reason: "dayOver",
    });
  });
});

describe("flipping", () => {
  const days = [
    dayOf(9, FULL),
    dayOf(2, FULL),
    dayOf(5, FULL, "EmptyToday"),
    dayOf(7, FULL),
    dayOf(null, FULL),
  ];

  it("lists the unhidden numbered channels in number order", () => {
    expect(flipOrder(days)).toEqual([2, 7, 9]);
  });

  it("steps up and down, skipping empty channels", () => {
    expect(stepChannel(days, 2, "up")).toBe(7);
    expect(stepChannel(days, 7, "up")).toBe(9);
    expect(stepChannel(days, 9, "down")).toBe(7);
    expect(stepChannel(days, 7, "down")).toBe(2);
  });

  it("wraps at both ends", () => {
    expect(stepChannel(days, 9, "up")).toBe(2);
    expect(stepChannel(days, 2, "down")).toBe(9);
  });

  it("steps from a channel that is not in the order", () => {
    expect(stepChannel(days, 5, "up")).toBe(7);
    expect(stepChannel(days, 5, "down")).toBe(2);
    expect(stepChannel(days, 100, "up")).toBe(2);
    expect(stepChannel(days, 0, "down")).toBe(9);
  });

  it("stays put with one channel, and has none with none", () => {
    const one = [dayOf(4, FULL)];
    expect(stepChannel(one, 4, "up")).toBe(4);
    expect(stepChannel(one, 4, "down")).toBe(4);
    const none = [dayOf(4, FULL, "NoMatches")];
    expect(stepChannel(none, 4, "up")).toBeNull();
    expect(firstChannel(none)).toBeNull();
    expect(firstChannel([])).toBeNull();
  });

  it("starts on the lowest channel", () => {
    expect(firstChannel(days)).toBe(2);
  });
});
