// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { AppState, type AppStateStatus } from "react-native";
import { trace } from "../debugTrace";
import { watchBackground } from "./watchBackground";

jest.mock("../debugTrace", () => ({ trace: jest.fn() }));

function fakeAppState(current: AppStateStatus) {
  let listener: ((state: AppStateStatus) => void) | null = null;
  const remove = jest.fn();
  Object.defineProperty(AppState, "currentState", {
    value: current,
    configurable: true,
    writable: true,
  });
  jest
    .spyOn(AppState, "addEventListener")
    .mockImplementation((_type, callback) => {
      listener = callback as (state: AppStateStatus) => void;
      return { remove };
    });
  return { remove, send: (state: AppStateStatus) => listener?.(state) };
}

function fakeGate() {
  const calls: string[] = [];
  return {
    calls,
    gate: {
      enter: () => calls.push("enter"),
      leave: () => calls.push("leave"),
    },
  };
}

const original = AppState.currentState;

afterEach(() => {
  jest.restoreAllMocks();
  Object.defineProperty(AppState, "currentState", {
    value: original,
    configurable: true,
    writable: true,
  });
});

describe("watchBackground", () => {
  it("traces every app state change as a fixed word (active, background, inactive, else other), so a stick run shows when Home arrives", () => {
    const app = fakeAppState("active");
    (trace as jest.Mock).mockClear();
    watchBackground(fakeGate().gate);
    app.send("inactive");
    app.send("background");
    app.send("active");
    app.send("unknown" as AppStateStatus);
    expect((trace as jest.Mock).mock.calls).toEqual([
      ["app:state", "inactive"],
      ["app:state", "background"],
      ["app:state", "active"],
      ["app:state", "other"],
    ]);
  });

  it("passes going to the background and coming back to the gate", () => {
    const app = fakeAppState("active");
    const { gate, calls } = fakeGate();
    watchBackground(gate);
    app.send("background");
    app.send("active");
    expect(calls).toEqual(["enter", "leave"]);
  });

  it("enters the gate at once when it starts in the background", () => {
    fakeAppState("background");
    const { gate, calls } = fakeGate();
    watchBackground(gate);
    expect(calls).toEqual(["enter"]);
  });

  it("does not enter at the start when the app is active", () => {
    fakeAppState("active");
    const { gate, calls } = fakeGate();
    watchBackground(gate);
    expect(calls).toEqual([]);
  });

  it("ignores states that are neither background nor active", () => {
    const app = fakeAppState("active");
    const { gate, calls } = fakeGate();
    watchBackground(gate);
    app.send("inactive");
    app.send("unknown");
    expect(calls).toEqual([]);
  });

  it("stops watching when asked", () => {
    const app = fakeAppState("active");
    watchBackground(fakeGate().gate)();
    expect(app.remove).toHaveBeenCalledTimes(1);
  });
});
