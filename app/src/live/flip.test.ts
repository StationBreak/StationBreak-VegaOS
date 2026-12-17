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

  describe("a key that is held (Fire's flipSettle and flipReleaseFallback, #430)", () => {
    const makeHeld = () => {
      const settled: number[] = [];
      const settler = new FlipSettler(
        {
          set: (cb, ms) => setTimeout(cb, ms),
          clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
        },
        SETTLE_MS,
        (n) => settled.push(n),
        1000,
      );
      return { settler, settled };
    };

    it("never tunes while the key is down: past the settle it waits for the release", () => {
      const { settler, settled } = makeHeld();
      expect(settler.press(days, 2, "up", 0)).toBe(4);
      jest.advanceTimersByTime(SETTLE_MS * 2);
      expect(settled).toEqual([]);
    });

    it("a tap's release tunes at the press plus the settle", () => {
      const { settler, settled } = makeHeld();
      settler.press(days, 2, "up", 0);
      jest.advanceTimersByTime(100);
      settler.release(100);
      jest.advanceTimersByTime(SETTLE_MS - 100 - 1);
      expect(settled).toEqual([]);
      jest.advanceTimersByTime(1);
      expect(settled).toEqual([4]);
    });

    it("a key held past the settle tunes at once when it comes up", () => {
      const { settler, settled } = makeHeld();
      settler.press(days, 2, "up", 0);
      jest.advanceTimersByTime(700);
      settler.release(700);
      jest.advanceTimersByTime(0);
      expect(settled).toEqual([4]);
    });

    it("tunes the channel the held steps reached, once", () => {
      const { settler, settled } = makeHeld();
      expect(settler.press(days, 2, "up", 0)).toBe(4);
      jest.advanceTimersByTime(550);
      expect(settler.press(days, 2, "up", 550)).toBe(6);
      jest.advanceTimersByTime(200);
      expect(settler.press(days, 2, "up", 750)).toBe(2);
      jest.advanceTimersByTime(100);
      settler.release(850);
      jest.advanceTimersByTime(SETTLE_MS);
      expect(settled).toEqual([2]);
    });

    it("a repeat that does not step keeps the key's fallback from running out", () => {
      const { settler, settled } = makeHeld();
      settler.press(days, 2, "up", 0);
      jest.advanceTimersByTime(900);
      settler.hold(900);
      jest.advanceTimersByTime(900);
      expect(settled).toEqual([]);
      jest.advanceTimersByTime(100);
      expect(settled).toEqual([4]);
    });

    it("tunes by the fallback when the release never comes", () => {
      const { settler, settled } = makeHeld();
      settler.press(days, 2, "up", 0);
      jest.advanceTimersByTime(999);
      expect(settled).toEqual([]);
      jest.advanceTimersByTime(1);
      expect(settled).toEqual([4]);
    });

    it("a release with nothing pending does nothing", () => {
      const { settler, settled } = makeHeld();
      settler.release(0);
      settler.hold(0);
      jest.advanceTimersByTime(5000);
      expect(settled).toEqual([]);
    });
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
  it("shows the banner on select (with its buttons) and info (plain), and Menu goes back a channel", () => {
    expect(pictureKeyOf("select", false)).toBe("actions");
    expect(pictureKeyOf("info", false)).toBe("banner");
    expect(pictureKeyOf("menu", false)).toBe("recall");
  });
  it("leaves back to others, and maps the sideways keys for the Select banner's buttons", () => {
    expect(pictureKeyOf("back", true)).toBeNull();
    expect(pictureKeyOf("left", true)).toBe("left");
    expect(pictureKeyOf("right", true)).toBe("right");
  });
  it("offers the results screen in debug builds only", () => {
    expect(pictureKeyOf("red", true)).toBe("results");
    expect(pictureKeyOf("red", false)).toBeNull();
  });
});
