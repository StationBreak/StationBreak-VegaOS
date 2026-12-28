import { FlipSettler } from "./flipSettler";

jest.mock("./onAir", () => ({
  stepChannel: (_days: unknown, from: number, direction: "up" | "down") =>
    direction === "up" ? from + 1 : from - 1,
}));

const DELAY = 500;

function settlerWith() {
  const tuned = jest.fn();
  const settler = new FlipSettler(
    {
      set: (callback, ms) => setTimeout(callback, ms),
      clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    },
    DELAY,
    tuned,
  );
  return { settler, tuned };
}

describe("flip settling", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("tunes once, on the last of a run of presses", () => {
    const { settler, tuned } = settlerWith();
    expect(settler.press([], 1, "up")).toBe(2);
    jest.advanceTimersByTime(DELAY - 1);
    expect(settler.press([], 1, "up")).toBe(3);
    jest.advanceTimersByTime(DELAY);
    expect(tuned.mock.calls).toEqual([[3]]);
    expect(settler.choosing).toBe(false);
  });

  it("waits for a key that is down, its repeats too, and tunes after the release", () => {
    const { settler, tuned } = settlerWith();
    settler.press([], 1, "up", 0);
    jest.advanceTimersByTime(DELAY);
    settler.hold(DELAY);
    jest.advanceTimersByTime(DELAY);
    expect(tuned).not.toHaveBeenCalled();
    settler.release(2 * DELAY);
    jest.advanceTimersByTime(0);
    expect(tuned.mock.calls).toEqual([[2]]);
  });

  it("tunes anyway when no release comes", () => {
    const { settler, tuned } = settlerWith();
    settler.press([], 1, "down", 0);
    jest.advanceTimersByTime(2 * DELAY);
    expect(tuned.mock.calls).toEqual([[0]]);
  });

  it("forgets a held key with the flip it drops: its late release does not hurry the next one", () => {
    const { settler, tuned } = settlerWith();
    settler.press([], 1, "up", 0);
    settler.cancel();
    settler.press([], 1, "up");
    settler.release(10 * DELAY);
    jest.advanceTimersByTime(DELAY - 1);
    expect(tuned).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(tuned.mock.calls).toEqual([[2]]);
  });
});
