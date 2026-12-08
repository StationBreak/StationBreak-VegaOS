// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { trace } from "../debugTrace";
import { watchBackground, type AppStateSource } from "./watchBackground";

jest.mock("../debugTrace", () => ({ trace: jest.fn() }));

type Word = "active" | "background" | "inactive" | "unknown";

// Vega's app-state manager as the watcher is given it: the current state, and a listener whose events the test sends.
function fakeManager(current: Word) {
  let listener: ((state: never) => void) | null = null;
  const remove = jest.fn();
  const events: string[] = [];
  const source: AppStateSource = {
    getCurrentState: () => current,
    addAppStateListener: (event, callback) => {
      events.push(event);
      listener = callback as (state: never) => void;
      return { remove } as unknown as ReturnType<
        AppStateSource["addAppStateListener"]
      >;
    },
  };
  return {
    source,
    remove,
    events,
    send: (state: Word | object) => listener?.(state as never),
  };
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

afterEach(() => jest.restoreAllMocks());

describe("watchBackground (the Kepler app-state manager)", () => {
  it("listens to the manager's change event, not react-native's AppState", () => {
    const m = fakeManager("active");
    watchBackground(fakeGate().gate, m.source);
    expect(m.events).toEqual(["change"]);
  });

  it("traces every app state change as a fixed word (active, background, inactive, else other), so a stick run shows when Home arrives", () => {
    const m = fakeManager("active");
    (trace as jest.Mock).mockClear();
    watchBackground(fakeGate().gate, m.source);
    m.send("inactive");
    m.send("background");
    m.send("active");
    m.send("unknown");
    m.send({ rootTag: 1, reconfigureReason: "homePressed" });
    expect((trace as jest.Mock).mock.calls).toEqual([
      ["app:state", "inactive"],
      ["app:state", "background"],
      ["app:state", "active"],
      ["app:state", "other"],
      ["app:state", "other"],
    ]);
  });

  it("passes going to the background (enter) and coming back (retune, once) to the gate", () => {
    const m = fakeManager("active");
    const { gate, calls } = fakeGate();
    watchBackground(gate, m.source);
    m.send("background");
    m.send("active");
    expect(calls).toEqual(["enter", "leave"]);
  });

  it("enters the gate at once when it starts in the background", () => {
    const { gate, calls } = fakeGate();
    watchBackground(gate, fakeManager("background").source);
    expect(calls).toEqual(["enter"]);
  });

  it("does not enter at the start when the app is active (or the manager does not know yet)", () => {
    for (const state of ["active", "unknown"] as const) {
      const { gate, calls } = fakeGate();
      watchBackground(gate, fakeManager(state).source);
      expect(calls).toEqual([]);
    }
  });

  it("ignores states that are neither background nor active, and the other kinds of change data", () => {
    const m = fakeManager("active");
    const { gate, calls } = fakeGate();
    watchBackground(gate, m.source);
    m.send("inactive");
    m.send("unknown");
    m.send("displayDisconnected" as never);
    m.send({ rootTag: 1, reconfigureReason: "homePressed" });
    expect(calls).toEqual([]);
  });

  it("stops watching when asked", () => {
    const m = fakeManager("active");
    watchBackground(fakeGate().gate, m.source)();
    expect(m.remove).toHaveBeenCalledTimes(1);
  });
});
