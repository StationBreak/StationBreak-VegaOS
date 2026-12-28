// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { STAY_CHECK_MS, watchStayCurrent } from "./stayCurrent";

describe("watchStayCurrent", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("asks on a return and while open, not in the background, and stops", () => {
    let state: "active" | "background" = "active";
    let change: (next: "active" | "background") => void = () => undefined;
    const remove = jest.fn();
    const due = jest.fn();
    const stop = watchStayCurrent(
      {
        getCurrentState: () => state,
        addAppStateListener: (_type: string, listener: unknown) => {
          change = listener as typeof change;
          return { remove };
        },
      } as unknown as Parameters<typeof watchStayCurrent>[0],
      due,
    );
    jest.advanceTimersByTime(STAY_CHECK_MS);
    expect(due).toHaveBeenCalledTimes(1);
    state = "background";
    change("background");
    jest.advanceTimersByTime(STAY_CHECK_MS);
    expect(due).toHaveBeenCalledTimes(1);
    change("active");
    expect(due).toHaveBeenCalledTimes(2);
    expect(due.mock.calls).toEqual([[false], [true]]);
    stop();
    state = "active";
    jest.advanceTimersByTime(STAY_CHECK_MS);
    expect(due).toHaveBeenCalledTimes(2);
    expect(remove).toHaveBeenCalled();
  });
});
