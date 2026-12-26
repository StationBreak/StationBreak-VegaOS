// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type {
  KeplerAppStateChangeData,
  KeplerAppStateEvent,
  KeplerAppStateStatus,
  OnEventCallback,
} from "@amazon-devices/react-native-kepler";
import { trace } from "../debugTrace";
import { BackgroundGate } from "./backgroundGate";
import { watchBackground, type AppStateSource } from "./watchBackground";

jest.mock("../debugTrace", () => ({ trace: jest.fn() }));

// Vega's app-state manager as the watcher is given it, typed from the package's own unions: the current state (the test moves it), and a
// listener per event whose events the test sends.
function fakeManager(current: KeplerAppStateStatus) {
  const listeners = new Map<KeplerAppStateEvent, OnEventCallback>();
  const removed: KeplerAppStateEvent[] = [];
  const subscribed: KeplerAppStateEvent[] = [];
  let state = current;
  const manager = {
    setState: (next: KeplerAppStateStatus) => {
      state = next;
    },
    source: {
      getCurrentState: () => state,
      addAppStateListener: (
        event: KeplerAppStateEvent,
        cb: OnEventCallback,
      ) => {
        subscribed.push(event);
        listeners.set(event, cb);
        return {
          remove: () => removed.push(event),
        } as unknown as ReturnType<AppStateSource["addAppStateListener"]>;
      },
    } satisfies AppStateSource,
    subscribed,
    removed,
    send: (event: KeplerAppStateEvent, data: KeplerAppStateChangeData) =>
      listeners.get(event)?.(data),
    change: (data: KeplerAppStateChangeData) => listeners.get("change")?.(data),
  };
  return manager;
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
  it("listens to the manager's change and focus events, not react-native's AppState", () => {
    const m = fakeManager("active");
    watchBackground(fakeGate().gate, m.source);
    expect(m.subscribed).toEqual(["change", "focus"]);
  });

  it("traces every app state change as a fixed word (active, background, inactive, else other), so a stick run shows when Home arrives", () => {
    const m = fakeManager("active");
    (trace as jest.Mock).mockClear();
    watchBackground(fakeGate().gate, m.source);
    m.change("inactive");
    m.change("background");
    m.change("active");
    m.change("unknown");
    m.change({ rootTag: 1, reconfigureReason: "homePressed" });
    m.change("displayDisconnected");
    expect((trace as jest.Mock).mock.calls).toEqual([
      ["app:state", "inactive"],
      ["app:state", "background"],
      ["app:state", "active"],
      ["app:state", "other"],
      ["app:state", "other"],
      ["app:state", "other"],
    ]);
  });

  it("passes going to the background (enter) and coming back (leave) to the gate, again and again", () => {
    const m = fakeManager("active");
    const { gate, calls } = fakeGate();
    watchBackground(gate, m.source);
    calls.length = 0;
    m.change("background");
    m.change("active");
    m.change("background");
    m.change("active");
    expect(calls).toEqual(["enter", "leave", "enter", "leave"]);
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
      expect(calls.filter((c) => c === "enter")).toEqual([]);
    }
  });

  it("ignores states that are neither background nor active, and the other kinds of change data", () => {
    const m = fakeManager("inactive");
    const { gate, calls } = fakeGate();
    watchBackground(gate, m.source);
    m.change("inactive");
    m.change("unknown");
    m.change("displayDisconnected");
    m.change("displayConnected");
    m.change({ rootTag: 1, reconfigureReason: "homePressed" });
    expect(calls).toEqual([]);
  });

  it("stops watching both events when asked", () => {
    const m = fakeManager("active");
    watchBackground(fakeGate().gate, m.source)();
    expect(m.removed).toEqual(["change", "focus"]);
  });
});

describe("the gate is reconciled with the manager's own state", () => {
  const real = () => {
    const calls: string[] = [];
    const gate = new BackgroundGate({
      dropTune: () => calls.push("drop"),
      releaseSource: () => calls.push("release"),
      retune: () => calls.push("retune"),
    });
    return { gate, calls };
  };

  it("a missed 'active' is recovered when the app gains focus: one retune", () => {
    const m = fakeManager("active");
    const { gate, calls } = real();
    watchBackground(gate, m.source);
    m.change("background");
    // The "active" change never arrives; the manager says active when focus comes.
    m.send("focus", "active");
    m.send("focus", "active");
    expect(calls).toEqual(["drop", "release", "retune"]);
  });

  it("a resubscribe (a new manager object) in the background does not enter again, and one that finds the app active leaves once", () => {
    const first = fakeManager("active");
    const { gate, calls } = real();
    const stop = watchBackground(gate, first.source);
    first.change("background");
    stop();
    // The screen subscribes again, to a new object that still says background: no second drop or release.
    const second = fakeManager("background");
    watchBackground(gate, second.source);
    expect(calls).toEqual(["drop", "release"]);
    // And to one that says active: the gate leaves, once.
    const third = fakeManager("active");
    watchBackground(gate, third.source);
    watchBackground(gate, third.source);
    expect(calls).toEqual(["drop", "release", "retune"]);
  });

  it("a focus while the manager reads background (and the gate is entered) does not leave", () => {
    const m = fakeManager("active");
    const { gate, calls } = real();
    watchBackground(gate, m.source);
    m.change("background");
    m.setState("background");
    m.send("focus", "background");
    m.send("focus", "background");
    expect(calls).toEqual(["drop", "release"]);
  });

  it("a focus while the manager reads active and the gate is not entered does nothing", () => {
    const m = fakeManager("active");
    const { gate, calls } = real();
    watchBackground(gate, m.source);
    m.send("focus", "active");
    m.send("focus", "active");
    expect(calls).toEqual([]);
  });

  it("a focus while the manager reads inactive or unknown changes nothing; a blur is not listened to and enters nothing", () => {
    const m = fakeManager("active");
    const { gate, calls } = real();
    watchBackground(gate, m.source);
    m.setState("inactive");
    m.send("focus", "inactive");
    m.setState("unknown");
    m.send("focus", "unknown");
    m.send("blur", "background");
    expect(m.subscribed).not.toContain("blur");
    expect(calls).toEqual([]);
  });

  it("says the state it read when focus arrives, as a fixed word", () => {
    const m = fakeManager("active");
    watchBackground(real().gate, m.source);
    (trace as jest.Mock).mockClear();
    m.setState("background");
    m.send("focus", "background");
    m.setState("active");
    m.send("focus", "active");
    m.setState("unknown");
    m.send("focus", "unknown");
    expect((trace as jest.Mock).mock.calls).toEqual([
      ["app:focus", "background"],
      ["app:focus", "active"],
      ["app:focus", "other"],
    ]);
  });

  it("enter and leave are idempotent on their own", () => {
    const { gate, calls } = real();
    gate.leave();
    gate.enter();
    gate.enter();
    gate.leave();
    gate.leave();
    expect(calls).toEqual(["drop", "release", "retune"]);
  });
});
