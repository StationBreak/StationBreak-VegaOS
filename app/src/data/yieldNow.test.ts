import { BACKGROUND_PAUSE_MS, backgroundYield, yieldNow } from "./yieldNow";

// The two pause profiles (#462): foreground is one native timer turn, background idles for BACKGROUND_PAUSE_MS.

describe("yieldNow profiles", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  const settled = (p: Promise<void>) => {
    const state = { done: false };
    void p.then(() => {
      state.done = true;
    });
    return state;
  };

  it("the background pause is 50 ms", () => {
    expect(BACKGROUND_PAUSE_MS).toBe(50);
  });

  it("the foreground pause waits one timer turn (0 ms), as before", async () => {
    const state = settled(yieldNow());
    await Promise.resolve();
    expect(state.done).toBe(false);
    await jest.advanceTimersByTimeAsync(0);
    expect(state.done).toBe(true);
  });

  it("the background pause waits at least BACKGROUND_PAUSE_MS", async () => {
    const state = settled(backgroundYield());
    await jest.advanceTimersByTimeAsync(BACKGROUND_PAUSE_MS - 1);
    expect(state.done).toBe(false);
    await jest.advanceTimersByTimeAsync(1);
    expect(state.done).toBe(true);
  });
});
