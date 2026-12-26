// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

const mockReport = jest.fn();
const mockFresh = { on: false };
// Vega's app-state manager: the hook listens to its "change" event.
const mockManager = {
  events: [] as string[],
  addAppStateListener: (event: string, callback: (s: string) => void) => {
    mockManager.events.push(event);
    mockManager.listener = callback;
    return { remove: mockManager.remove };
  },
  listener: null as ((s: string) => void) | null,
  remove: jest.fn(),
};
jest.mock(
  "@amazon-devices/react-native-kepler",
  // `mockFreshManager`: a new manager object for every render, as a hook that did not keep its identity would give.
  () => ({
    useKeplerAppStateManager: () =>
      mockFresh.on ? { ...mockManager } : mockManager,
  }),
  { virtual: true },
);
jest.mock("@amazon-devices/kepler-performance-api", () => ({
  useReportFullyDrawn: () => mockReport,
}));

import { loadReportFullyDrawn, useFullyDrawn } from "./fullyDrawn";

const remove = mockManager.remove;

beforeEach(() => {
  mockReport.mockReset();
  remove.mockReset();
  mockManager.events.length = 0;
  mockManager.listener = null;
  mockFresh.on = false;
});

afterEach(() => jest.restoreAllMocks());

function Probe({ ready }: { ready: boolean }) {
  useFullyDrawn(ready);
  return null;
}

let mounted: ReactTestRenderer | null = null;
function show(ready: boolean) {
  act(() => {
    if (mounted === null) mounted = create(<Probe ready={ready} />);
    else mounted.update(<Probe ready={ready} />);
  });
}
afterEach(() => {
  act(() => mounted?.unmount());
  mounted = null;
});

describe("the fully drawn marker (#164, G4)", () => {
  it("reports once when the first screen is ready, not before and not again on a re-render", () => {
    show(false);
    expect(mockReport).not.toHaveBeenCalled();
    show(true);
    expect(mockReport).toHaveBeenCalledTimes(1);
    show(true);
    expect(mockReport).toHaveBeenCalledTimes(1);
  });

  it("a screen that goes back to loading and is ready again is not a new cold start", () => {
    show(true);
    show(false);
    show(true);
    expect(mockReport).toHaveBeenCalledTimes(1);
  });

  it("reports again when the app returns from the background, and only then", () => {
    show(true);
    mockReport.mockClear();
    act(() => mockManager.listener?.("active"));
    expect(mockReport).not.toHaveBeenCalled();
    act(() => mockManager.listener?.("background"));
    expect(mockReport).not.toHaveBeenCalled();
    act(() => mockManager.listener?.("active"));
    expect(mockReport).toHaveBeenCalledTimes(1);
    act(() => mockManager.listener?.("inactive"));
    act(() => mockManager.listener?.("active"));
    expect(mockReport).toHaveBeenCalledTimes(2);
  });

  it("a return from the background before the first screen is ready reports nothing", () => {
    show(false);
    act(() => mockManager.listener?.("background"));
    act(() => mockManager.listener?.("active"));
    expect(mockReport).not.toHaveBeenCalled();
  });

  it("a manager object that changes with every render resubscribes (one in, one out) and still reports the warm start once: the away flag survives", () => {
    mockFresh.on = true;
    show(true);
    mockReport.mockClear();
    const subscribed = mockManager.events.length;
    act(() => mockManager.listener?.("background"));
    // Re-renders while the app is away: each gets a new manager object, so the hook subscribes again to it.
    show(true);
    show(true);
    expect(mockManager.events.length).toBe(subscribed + 2);
    expect(remove).toHaveBeenCalledTimes(2);
    expect(mockReport).not.toHaveBeenCalled();
    act(() => mockManager.listener?.("active"));
    expect(mockReport).toHaveBeenCalledTimes(1);
    act(() => mockManager.listener?.("active"));
    expect(mockReport).toHaveBeenCalledTimes(1);
  });

  it("stops watching the app state when the screen goes", () => {
    show(true);
    act(() => mounted?.unmount());
    mounted = null;
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it("a platform that throws when the marker is reported does not break the app", () => {
    mockReport.mockImplementation(() => {
      throw new Error("performance.reportFullyDrawn is not a function");
    });
    expect(() => show(true)).not.toThrow();
  });
});

describe("loading the platform's hook (#120: an OS without the module)", () => {
  it("is null when loading the package throws, and says nothing about why", () => {
    const loaded = loadReportFullyDrawn(() => {
      throw new Error(
        "native module missing https://x.example/?api_key=SECRET",
      );
    });
    expect(loaded).toBeNull();
  });

  it("is null when the package has no useReportFullyDrawn function", () => {
    expect(loadReportFullyDrawn(() => ({}))).toBeNull();
    expect(loadReportFullyDrawn(() => undefined)).toBeNull();
    expect(
      loadReportFullyDrawn(() => ({ useReportFullyDrawn: "nope" })),
    ).toBeNull();
  });

  it("is the package's hook when it loads", () => {
    const hook = () => () => undefined;
    expect(loadReportFullyDrawn(() => ({ useReportFullyDrawn: hook }))).toBe(
      hook,
    );
  });

  it("listens to the Kepler manager's change event, not react-native's AppState", () => {
    show(true);
    expect(mockManager.events).toEqual(["change"]);
  });
});
