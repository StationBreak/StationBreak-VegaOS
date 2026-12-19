// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { Dimensions } from "react-native";
import { dpFor } from "../layout/designScale";
import React from "react";
import { AccessibilityInfo, Animated } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import {
  ProgressSpinner,
  SPINNER_DELAY_MS,
  StatusLine,
} from "./ProgressSpinner";

const stop = jest.fn();
const start = jest.fn();

beforeEach(() => {
  jest.useFakeTimers();
  stop.mockClear();
  start.mockClear();
  jest.spyOn(Animated, "loop").mockImplementation(
    () =>
      ({
        start,
        stop,
        reset: jest.fn(),
      }) as unknown as Animated.CompositeAnimation,
  );
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const mount = async (
  node: React.ReactElement,
  reduced = false,
): Promise<ReactTestRenderer> => {
  jest
    .spyOn(AccessibilityInfo, "isReduceMotionEnabled")
    .mockResolvedValue(reduced);
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(node);
  });
  return tree;
};
const spinners = (tree: ReactTestRenderer) =>
  tree.root.findAll((n) => n.props.testID === "progress-spinner");
const json = (tree: ReactTestRenderer) => JSON.stringify(tree.toJSON());

describe("ProgressSpinner (Fire's ProgressSpinner)", () => {
  it("turns on the native driver, once per 1100 ms, and stops on unmount", async () => {
    const timings = jest.spyOn(Animated, "timing");
    const tree = await mount(<ProgressSpinner />);
    expect(start).toHaveBeenCalledTimes(1);
    expect(timings.mock.calls[0][1]).toMatchObject({
      duration: 1100,
      toValue: 1,
      useNativeDriver: true,
    });
    expect(stop).not.toHaveBeenCalled();
    act(() => tree.unmount());
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it("is 28 dp square with a 4 wide round 270 degree arc", async () => {
    const tree = await mount(<ProgressSpinner />);
    const svg = tree.root.find((n) => (n.type as unknown) === "Svg");
    expect(svg.props).toMatchObject({
      width: dpFor(Dimensions.get("window").width)(28),
      height: dpFor(Dimensions.get("window").width)(28),
    });
    const arc = tree.root.find((n) => (n.type as unknown) === "Circle");
    expect(arc.props).toMatchObject({
      r: 12,
      strokeWidth: 4,
      strokeLinecap: "round",
    });
    const [dash] = String(arc.props.strokeDasharray).split(" ");
    expect(Number(dash)).toBeCloseTo(2 * Math.PI * 12 * 0.75);
  });

  it("holds still, with no loop, when the viewer has reduced motion", async () => {
    const tree = await mount(<ProgressSpinner />, true);
    expect(spinners(tree)).not.toHaveLength(0);
    // Motion is on until the system answers, so the loop starts and is stopped when it does.
    expect(stop).toHaveBeenCalledTimes(start.mock.calls.length);
    expect(json(tree)).not.toContain("rotate");
  });

  it("is named only when given a label", async () => {
    const plain = await mount(<ProgressSpinner />);
    expect(json(plain)).not.toContain("aria-label");
    const named = await mount(<ProgressSpinner label="Working" />);
    expect(json(named)).toContain('"aria-label":"Working"');
  });
});

describe("StatusLine", () => {
  it("shows the spinner at once with no delay", async () => {
    const tree = await mount(<StatusLine text="Checking your server…" />);
    expect(spinners(tree)).not.toHaveLength(0);
    expect(json(tree)).toContain("Checking your server…");
  });

  it("shows the text at once and the spinner only after the delay", async () => {
    const tree = await mount(
      <StatusLine text="Testing…" delayMs={SPINNER_DELAY_MS} />,
    );
    expect(json(tree)).toContain("Testing…");
    expect(spinners(tree)).toHaveLength(0);
    act(() => jest.advanceTimersByTime(SPINNER_DELAY_MS - 1));
    expect(spinners(tree)).toHaveLength(0);
    act(() => jest.advanceTimersByTime(1));
    expect(spinners(tree)).not.toHaveLength(0);
    expect(start).toHaveBeenCalledTimes(1);
  });

  it("never shows the spinner if it goes away before the delay, and stops it when it goes after", async () => {
    const early = await mount(
      <StatusLine text="Testing…" delayMs={SPINNER_DELAY_MS} />,
    );
    act(() => early.unmount());
    act(() => jest.advanceTimersByTime(SPINNER_DELAY_MS * 2));
    expect(start).not.toHaveBeenCalled();
    const late = await mount(<StatusLine text="Signing in…" />);
    act(() => late.unmount());
    expect(stop).toHaveBeenCalledTimes(1);
  });
});

describe("the spinner is 400 ms late where Fire's is", () => {
  it("is Fire's SPINNER_DELAY_MS", () => {
    expect(SPINNER_DELAY_MS).toBe(400);
  });
});
