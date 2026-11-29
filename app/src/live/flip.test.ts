import { dayOf, FULL } from "./liveFixtures";
import { FlipSettler } from "./flipSettler";
import { pictureKeyOf } from "./liveKeys";
import { SETTLE_MS } from "./liveTimings";

const days = [
  dayOf(2, FULL),
  dayOf(4, FULL),
  dayOf(6, FULL),
  dayOf(8, FULL, "NoMatches"),
];

describe("FlipSettler", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  const make = () => {
    const settled: number[] = [];
    const settler = new FlipSettler(
      {
        set: (cb, ms) => setTimeout(cb, ms),
        clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
      },
      SETTLE_MS,
      (n) => settled.push(n),
    );
    return { settler, settled };
  };

  it("moves the shown channel at once and retunes after 400 ms", () => {
    const { settler, settled } = make();
    expect(settler.press(days, 2, "up")).toBe(4);
    jest.advanceTimersByTime(SETTLE_MS - 1);
    expect(settled).toEqual([]);
    jest.advanceTimersByTime(1);
    expect(settled).toEqual([4]);
  });

  it("tunes once, on the last channel, for a run of presses", () => {
    const { settler, settled } = make();
    expect(settler.press(days, 2, "up")).toBe(4);
    jest.advanceTimersByTime(300);
    expect(settler.press(days, 2, "up")).toBe(6);
    jest.advanceTimersByTime(300);
    expect(settler.press(days, 2, "up")).toBe(2); // wraps, skipping the empty channel
    jest.advanceTimersByTime(SETTLE_MS);
    expect(settled).toEqual([2]);
  });

  it("starts from the tuned channel again once settled", () => {
    const { settler, settled } = make();
    settler.press(days, 2, "down");
    jest.advanceTimersByTime(SETTLE_MS);
    expect(settled).toEqual([6]);
    expect(settler.press(days, 6, "down")).toBe(4);
  });

  it("drops a flip that was cancelled", () => {
    const { settler, settled } = make();
    settler.press(days, 2, "up");
    settler.cancel();
    jest.advanceTimersByTime(SETTLE_MS * 2);
    expect(settled).toEqual([]);
  });

  it("does nothing when no channel can be flipped to", () => {
    const { settler, settled } = make();
    expect(settler.press([dayOf(2, FULL, "NoMatches")], 2, "up")).toBeNull();
    jest.advanceTimersByTime(SETTLE_MS * 2);
    expect(settled).toEqual([]);
  });
});

describe("pictureKeyOf", () => {
  it("maps the flip keys", () => {
    expect(pictureKeyOf("up", false)).toBe("flipUp");
    expect(pictureKeyOf("channel_up", false)).toBe("flipUp");
    expect(pictureKeyOf("down", false)).toBe("flipDown");
    expect(pictureKeyOf("channel_down", false)).toBe("flipDown");
  });
  it("shows the banner on select and info, and Menu goes back a channel", () => {
    for (const k of ["select", "info"]) {
      expect(pictureKeyOf(k, false)).toBe("banner");
    }
    expect(pictureKeyOf("menu", false)).toBe("recall");
  });
  it("leaves back, and the sideways keys, to others", () => {
    for (const k of ["back", "left", "right"]) {
      expect(pictureKeyOf(k, true)).toBeNull();
    }
  });
  it("offers the results screen in debug builds only", () => {
    expect(pictureKeyOf("red", true)).toBe("results");
    expect(pictureKeyOf("red", false)).toBeNull();
  });
});
