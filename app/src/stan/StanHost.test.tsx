// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React from "react";
import { AccessibilityInfo, Animated } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { Svg } from "@amazon-devices/react-native-svg";
import { Stan } from "./Stan";
import { StanCorner, StanHost } from "./StanHost";
import { STAN_POSES, type StanPose } from "./stanArt";
import type { StanCue } from "./stanCues";
import { STAN_COLORS } from "./stanStyle";
import { GuideThemeProvider } from "../layout/GuideThemeContext";

const mount = (node: React.ReactElement): ReactTestRenderer => {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(node);
  });
  return tree;
};
const POSES = Object.keys(STAN_POSES) as StanPose[];
const json = (tree: ReactTestRenderer) => JSON.stringify(tree.toJSON());

describe("Stan", () => {
  it.each(POSES)(
    "renders the %s pose in the art's box, one element per part",
    (pose) => {
      const tree = mount(<Stan pose={pose} width={300} />);
      const svg = tree.root.findByType(Svg);
      expect(svg.props.viewBox).toBe("-290 -320 600 520");
      expect(svg.props.height).toBe(260);
      // The Svg's children are the pose's parts, none dropped.
      const drawn = tree.toJSON() as { children: unknown[] };
      expect(drawn.children).toHaveLength(STAN_POSES[pose].length);
      // The art uses nothing Vega's react-native-svg lacks (no Polygon, no clip, no pattern).
      expect(json(tree)).not.toMatch(/Polygon|Polyline|ClipPath|Pattern/);
    },
  );

  it("paints with Fire's colours, and trades cream and ink on Light", () => {
    const dark = mount(<Stan pose="asleep" width={300} />);
    for (const hex of Object.values(STAN_COLORS.dark)) {
      expect(json(dark)).toContain(hex);
    }
    const light = mount(
      <GuideThemeProvider theme="light" setTheme={() => undefined}>
        <Stan pose="awake" width={300} />
      </GuideThemeProvider>,
    );
    expect(STAN_COLORS.light.cream).toBe(STAN_COLORS.dark.ink);
    expect(STAN_COLORS.light.accent).toBe("#E8642C");
    expect(json(light)).toContain(STAN_COLORS.light.cream);
  });
});

describe("the Stan host", () => {
  const texts = (tree: ReactTestRenderer) =>
    tree.root.findAll((n) => (n.type as unknown) === "Text");

  it("shows the line in a bubble above him, in the cue's mood", () => {
    const tree = mount(<StanHost cue={{ mood: "busy", line: "STAND BY…" }} />);
    expect(json(tree)).toContain("STAND BY…");
    expect(tree.root.findAllByType(Svg)).toHaveLength(2); // Stan and the bubble's tail
  });

  it("draws no bubble for a null or blank line", () => {
    for (const line of [null, "", "  "]) {
      const tree = mount(<StanHost cue={{ mood: "shrug", line }} />);
      expect(texts(tree)).toHaveLength(0);
      expect(tree.root.findAllByType(Svg)).toHaveLength(1);
    }
  });

  it("is invisible to accessibility and to the remote", () => {
    const tree = mount(<StanHost cue={{ mood: "idle", line: "HELLO" }} />);
    const host = tree.root.findByProps({
      importantForAccessibility: "no-hide-descendants",
    });
    expect(host.props.pointerEvents).toBe("none");
    expect(host.props.accessible).toBe(false);
    expect(tree.root.findAll((n) => n.props.focusable === true)).toHaveLength(
      0,
    );
  });

  it("is left out in the corner with no cue", () => {
    expect(mount(<StanCorner cue={null} />).toJSON()).toBeNull();
    const cue: StanCue = { mood: "idle", line: "HI" };
    expect(json(mount(<StanCorner cue={cue} />))).toContain("HI");
  });
});

describe("the Stan host's motion", () => {
  const stop = jest.fn();
  const start = jest.fn();
  beforeEach(() => {
    stop.mockClear();
    start.mockClear();
    jest
      .spyOn(Animated, "loop")
      .mockImplementation(
        () => ({ start, stop }) as unknown as Animated.CompositeAnimation,
      );
    jest
      .spyOn(AccessibilityInfo, "isReduceMotionEnabled")
      .mockResolvedValue(false);
  });
  afterEach(() => jest.restoreAllMocks());
  const mountNow = async (cue: StanCue) => {
    let tree!: ReactTestRenderer;
    await act(async () => {
      tree = create(<StanHost cue={cue} />);
    });
    return tree;
  };
  const durations = (spy: jest.SpyInstance) =>
    spy.mock.calls.map(([, c]) => c.duration);

  it("bobs on one native loop for as long as he is up", async () => {
    const tree = await mountNow({ mood: "idle", line: null });
    expect(start).toHaveBeenCalledTimes(1);
    act(() => tree.unmount());
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it("pops the bubble in over 160 ms on the native driver, and says it in Ranchers", async () => {
    const timing = jest.spyOn(Animated, "timing");
    const tree = await mountNow({ mood: "idle", line: "HELLO" });
    expect(durations(timing)).toContain(160);
    for (const [, c] of timing.mock.calls) expect(c.useNativeDriver).toBe(true);
    expect(json(tree)).toContain('"fontFamily":"Ranchers-Regular"');
  });

  it("hops once when he is pleased, and not otherwise", async () => {
    const timing = jest.spyOn(Animated, "timing");
    await mountNow({ mood: "pleased", line: null });
    expect(durations(timing)).toContain(600);
    timing.mockClear();
    await mountNow({ mood: "shrug", line: null });
    expect(durations(timing)).not.toContain(600);
  });

  it("with reduce motion on the bubble just appears and he does not hop", async () => {
    jest
      .spyOn(AccessibilityInfo, "isReduceMotionEnabled")
      .mockResolvedValue(true);
    await mountNow({ mood: "pleased", line: "YAY" });
    // Whatever began before the system answered is stopped; nothing is left running.
    expect(stop.mock.calls.length).toBe(start.mock.calls.length);
  });
});
