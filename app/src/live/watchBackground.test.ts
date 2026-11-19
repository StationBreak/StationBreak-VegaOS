// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { AppState, type AppStateStatus } from "react-native";
import { watchBackground } from "./watchBackground";

function fakeAppState() {
  let listener: ((state: AppStateStatus) => void) | null = null;
  const remove = jest.fn();
  jest
    .spyOn(AppState, "addEventListener")
    .mockImplementation((_type, callback) => {
      listener = callback as (state: AppStateStatus) => void;
      return { remove };
    });
  return {
    remove,
    send: (state: AppStateStatus) => listener?.(state),
  };
}

afterEach(() => jest.restoreAllMocks());

describe("watchBackground", () => {
  it("reports going to the background and coming back, once each", () => {
    const app = fakeAppState();
    const calls: string[] = [];
    watchBackground(
      () => calls.push("background"),
      () => calls.push("foreground"),
    );
    app.send("background");
    app.send("background");
    app.send("active");
    app.send("active");
    expect(calls).toEqual(["background", "foreground"]);
  });

  it("does not report a return it never saw leave", () => {
    const app = fakeAppState();
    const onForeground = jest.fn();
    watchBackground(jest.fn(), onForeground);
    app.send("active");
    app.send("inactive");
    expect(onForeground).not.toHaveBeenCalled();
  });

  it("reports each later trip", () => {
    const app = fakeAppState();
    const onBackground = jest.fn();
    const onForeground = jest.fn();
    watchBackground(onBackground, onForeground);
    for (let trip = 0; trip < 3; trip++) {
      app.send("background");
      app.send("active");
    }
    expect(onBackground).toHaveBeenCalledTimes(3);
    expect(onForeground).toHaveBeenCalledTimes(3);
  });

  it("stops watching when asked", () => {
    const app = fakeAppState();
    watchBackground(jest.fn(), jest.fn())();
    expect(app.remove).toHaveBeenCalledTimes(1);
  });
});
