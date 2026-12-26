// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React from "react";
import { act, create } from "react-test-renderer";
import type { KidsLock, KidsLockStatus } from "@stationbreak/core";
import { useKidsIdleFallback } from "./useKidsIdleFallback";

// The app's wiring of the idle fallback: it hears every remote key and each return to the foreground, and turns the mode on after two hours.

// Vega's app-state manager: the listener each event name was given, and whether adding one throws (no component instance).
const mockListeners: Record<string, (data?: unknown) => void> = {};
const mockRemoved = jest.fn();
let mockManagerThrows = false;
const mockManager = {
  addEventListener: (name: string, cb: (data?: unknown) => void) => {
    if (mockManagerThrows) throw new Error("no component instance");
    mockListeners[name] = cb;
    return { remove: mockRemoved };
  },
};
jest.mock("../debugTrace", () => ({ trace: jest.fn() }));
let mockKey:
  ((event?: { eventType: string; eventKeyAction?: number }) => void) | null =
  null;
jest.mock(
  "@amazon-devices/react-native-kepler",
  () => ({
    useTVEventHandler: (h: typeof mockKey) => {
      mockKey = h;
    },
    useKeplerAppStateManager: () => mockManager,
  }),
  { virtual: true },
);
const mockClock = { mono: 0, wall: 1_700_000_000_000 };
jest.mock("./kidsLockPlatform", () => ({
  jsLockClock: () => ({
    monotonicMs: () => mockClock.mono,
    wallMs: () => mockClock.wall,
  }),
}));

const HOUR = 60 * 60 * 1000;
const off: KidsLockStatus = {
  kind: "known",
  state: { enabled: false, cap: "kids", pinSet: true },
};

function mount() {
  const enable = jest.fn(async () => true);
  const stopped = jest.fn();
  const lock = {
    status: () => off,
    subscribe: () => stopped,
    enable,
  } as unknown as KidsLock;
  const Probe = () => {
    useKidsIdleFallback(lock);
    return null;
  };
  let tree!: ReturnType<typeof create>;
  act(() => {
    tree = create(<Probe />);
  });
  const pass = (ms: number) => {
    mockClock.mono += ms;
    mockClock.wall += ms;
    act(() => {
      jest.advanceTimersByTime(ms);
    });
  };
  return {
    enable,
    stopped,
    tree,
    pass,
    // The app returns from Home: the manager's change events.
    foreground: (state: string) => mockListeners.change?.(state),
  };
}

beforeEach(() => {
  jest.useFakeTimers();
  mockClock.mono = 0;
  mockKey = null;
  mockManagerThrows = false;
  mockRemoved.mockClear();
  for (const k of Object.keys(mockListeners)) delete mockListeners[k];
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe("useKidsIdleFallback", () => {
  it("turns the mode on after two hours with no key, and a key starts the wait over", () => {
    const m = mount();
    m.pass(1.5 * HOUR);
    act(() => mockKey?.({ eventType: "select", eventKeyAction: 0 }));
    m.pass(1.5 * HOUR);
    expect(m.enable).not.toHaveBeenCalled();
    m.pass(0.6 * HOUR);
    expect(m.enable).toHaveBeenCalledTimes(1);
  });

  it("looks at the time again when the app returns to the foreground", () => {
    const m = mount();
    // The TV slept: the clocks moved, the timer did not.
    mockClock.mono += 3 * HOUR;
    mockClock.wall += 3 * HOUR;
    m.foreground("background");
    expect(m.enable).not.toHaveBeenCalled();
    act(() => m.foreground("active"));
    expect(m.enable).toHaveBeenCalledTimes(1);
  });

  it("stops watching on unmount", () => {
    const m = mount();
    act(() => m.tree.unmount());
    expect(m.stopped).toHaveBeenCalled();
    expect(mockRemoved).toHaveBeenCalled();
    m.pass(3 * HOUR);
    expect(m.enable).not.toHaveBeenCalled();
  });

  it("counts a key press, not a release, a focus or a blur", () => {
    const m = mount();
    m.pass(1.5 * HOUR);
    for (const event of [
      { eventType: "select", eventKeyAction: 1 },
      { eventType: "focus" },
      { eventType: "blur", eventKeyAction: 0 },
      { eventType: "" },
    ]) {
      act(() => mockKey?.(event));
    }
    m.pass(0.6 * HOUR);
    expect(m.enable).toHaveBeenCalledTimes(1);
  });

  it("rechecks on Vega's app-state manager: change to active and focus (the source that reaches JS on the stick)", () => {
    for (const [name, data] of [
      ["change", "active"],
      ["focus", undefined],
    ] as const) {
      const m = mount();
      mockClock.mono += 3 * HOUR;
      mockClock.wall += 3 * HOUR;
      if (name === "change") {
        act(() => mockListeners[name]?.("background"));
        expect(m.enable).not.toHaveBeenCalled();
      }
      act(() => mockListeners[name]?.(data));
      expect(m.enable).toHaveBeenCalledTimes(1);
      act(() => m.tree.unmount());
      expect(mockRemoved).toHaveBeenCalled();
      mockClock.mono = 0;
    }
  });

  it("a manager with no component instance does not break the hook: keys and the timer still work", () => {
    mockManagerThrows = true;
    const m = mount();
    m.pass(2.1 * HOUR);
    expect(m.enable).toHaveBeenCalledTimes(1);
  });

  it("a return to the foreground before the timeout does not turn the mode on", () => {
    const m = mount();
    mockClock.mono += 1 * HOUR;
    mockClock.wall += 1 * HOUR;
    act(() => mockListeners.focus?.());
    act(() => mockListeners.change?.("active"));
    expect(m.enable).not.toHaveBeenCalled();
  });

  it("a listener that throws on remove does not stop the others being removed or the unmount", () => {
    const m = mount();
    mockRemoved.mockImplementationOnce(() => {
      throw new Error("gone");
    });
    expect(() => act(() => m.tree.unmount())).not.toThrow();
    // Both listeners (change and focus) were asked to go, although the first threw.
    expect(mockRemoved).toHaveBeenCalledTimes(2);
  });
});
