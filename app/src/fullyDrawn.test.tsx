// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React from "react";
import { AppState, type AppStateStatus } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

const mockReport = jest.fn();
jest.mock("@amazon-devices/kepler-performance-api", () => ({
  useReportFullyDrawn: () => mockReport,
}));

import { loadReportFullyDrawn, useFullyDrawn } from "./fullyDrawn";

let listener: ((state: AppStateStatus) => void) | null = null;
const remove = jest.fn();

beforeEach(() => {
  mockReport.mockReset();
  remove.mockReset();
  listener = null;
  jest
    .spyOn(AppState, "addEventListener")
    .mockImplementation((_type, callback) => {
      listener = callback as (state: AppStateStatus) => void;
      return { remove } as unknown as ReturnType<
        typeof AppState.addEventListener
      >;
    });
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
    act(() => listener?.("active"));
    expect(mockReport).not.toHaveBeenCalled();
    act(() => listener?.("background"));
    expect(mockReport).not.toHaveBeenCalled();
    act(() => listener?.("active"));
    expect(mockReport).toHaveBeenCalledTimes(1);
    act(() => listener?.("inactive"));
    act(() => listener?.("active"));
    expect(mockReport).toHaveBeenCalledTimes(2);
  });

  it("a return from the background before the first screen is ready reports nothing", () => {
    show(false);
    act(() => listener?.("background"));
    act(() => listener?.("active"));
    expect(mockReport).not.toHaveBeenCalled();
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
});
